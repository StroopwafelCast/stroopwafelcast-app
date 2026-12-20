import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useKeepAwake } from 'expo-keep-awake';
import { getLocales } from 'expo-localization';
import { NavigationBar } from 'expo-navigation-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { $api, fetchClient, type PlaybackInfo, serverHeaders, serverUrl } from '@/api/client';
import { type AssetSource, MenuView } from '@/components/disc/menu-view';
import { Failure, Player } from '@/components/player/player';
import { Loading } from '@/components/ui';
import { buttonsFor, type MenuCell } from '@/lib/disc/overlay';
import { programOnPhone } from '@/lib/disc/saved';
import type { Download } from '@/lib/download-state';
import {
  finishedDownload,
  savedDiscAsset,
  savedDiscCell,
  savedDiscProgram,
  savedInfo,
  saveDiscState,
} from '@/lib/downloads';
import { DvdMachine, Menu, type Output, type Program, type Snapshot } from '@/lib/disc/vm';
import { hasFeature } from '@/lib/features';
import { useServerReachable } from '@/lib/reachable';
import { session } from '@/lib/session';

/** In the intro, titles at least this long are the film itself: not played, the menu is shown instead. */
const FILM = 600;

/** A disc whose intro never reaches a menu gives up after this many steps. */
const INTRO_STEPS = 400;

/**
 * What's kept per user: the machine's registers and resume point, and the intro menus' answers (by cell). `entered`
 * false: only its film was played, so the disc hasn't set its registers yet.
 */
type Saved = Snapshot & { answers?: Record<string, number>; entered?: boolean };

function parseSaved(state: string | null | undefined): Saved | null {
  if (!state) return null;
  try {
    const saved = JSON.parse(state) as Saved;
    return Array.isArray(saved.gprm) && Array.isArray(saved.sprm) ? saved : null;
  } catch {
    return null;
  }
}

const message = (e: unknown, fallback: string) =>
  e && typeof e === 'object' && 'title' in e && typeof e.title === 'string'
    ? e.title
    : e instanceof Error
      ? e.message
      : fallback;

/**
 * Where the disc's page reads the disc from: the server, or a download with its menus (its main title then plays
 * from the phone; another title only from the server, when it answers).
 */
type DiscSource = {
  local?: { download: Download; info: PlaybackInfo };
  /** The server answered: titles that weren't downloaded can come from it. */
  online: boolean;
};

/**
 * A disc menu that couldn't be shown: written to the phone's log and the server's (a server listing `disc-problems`),
 * so it can be looked into while the film plays instead.
 */
function reportProblem(fileId: string, problem: string) {
  console.warn(`The disc's menu failed, the film plays instead: ${problem}`);
  if (!hasFeature(session().server, 'disc-problems')) return;
  void fetchClient
    .POST('/api/discs/{fileId}/problems', { params: { path: { fileId } }, body: { problem } })
    .catch(() => undefined);
}

/**
 * A DVD, as on the web: its film straight away, and from the Disc menu button the way a player does: its menus here
 * (pictures, music, buttons), its titles in the film player, the disc's own commands deciding what comes next. The
 * intro (warnings, idents, trailers) is skipped; a menu the intro asks something in (a country) is answered once and
 * the answer replayed on later visits. [t]: into the film at that point (Continue).
 */
export default function DiscRoute() {
  // [local]: from the download (the play route decided, as for a film).
  const { id, t, local: fromPhone } = useLocalSearchParams<{ id: string; t?: string; local?: string }>();
  const [onPhone] = useState(() => {
    const download = fromPhone ? finishedDownload(id) : undefined;
    const saved = download ? savedDiscProgram(download) : null;
    const info = download ? savedInfo(download) : null;
    return download && saved && info ? { download, saved, info } : null;
  });
  const info = $api.useQuery('get', '/api/items/{id}/playback', { params: { path: { id } } }, { enabled: !onPhone });
  const fileId = onPhone?.saved.fileId ?? (info.data?.disc ? info.data.fileId : undefined);
  const program = $api.useQuery(
    'get',
    '/api/discs/{fileId}',
    { params: { path: { fileId: fileId ?? '' } } },
    { enabled: !!fileId, staleTime: 0, retry: onPhone ? false : 3 },
  );
  // The state saved on the last visit comes with the program: one cached from before it was saved won't do.
  const fresh = program.isSuccess && program.isFetchedAfterMount;
  // Known to be out of reach: not waited for (an iPhone gives a server that's elsewhere a minute).
  const reachable = useServerReachable();
  const unreachable = program.isError || program.fetchStatus === 'paused' || !reachable;
  // Once the download has started it goes on, also when the server is back before its answer.
  const [begun, setBegun] = useState(false);
  if (onPhone && !begun && (fresh || unreachable)) setBegun(true);
  const ready: Program | null = onPhone
    ? begun || fresh || unreachable
      ? programOnPhone(onPhone.saved, onPhone.download, fresh ? program.data : null)
      : null
    : fresh
      ? program.data
      : null;
  const source = useMemo<DiscSource>(
    () => ({ local: onPhone ? { download: onPhone.download, info: onPhone.info } : undefined, online: fresh }),
    [onPhone, fresh],
  );
  useKeepAwake();

  // The disc's program couldn't be read from the server: its film plays straight away (no Disc menu), reported.
  const filmInstead = !onPhone && program.isError && info.data?.disc ? info.data : null;
  useEffect(() => {
    if (!filmInstead?.disc) return;
    reportProblem(filmInstead.fileId, `program: ${message(program.error, 'couldn’t be read')}`);
    router.replace({ pathname: '/play/[id]', params: { id, title: filmInstead.disc.title, ...(t ? { t } : {}) } });
  }, [filmInstead, program.error, id, t]);

  return (
    <View style={styles.page}>
      <StatusBar hidden />
      <NavigationBar hidden />
      {filmInstead ? (
        <Loading />
      ) : !onPhone && (info.isError || program.isError) ? (
        <Failure message={message(info.error ?? program.error, 'This disc can’t be played.')} />
      ) : !onPhone && info.data && !info.data.disc ? (
        <Failure message="This film isn’t a disc." />
      ) : !ready || !fileId ? (
        <Loading />
      ) : (
        <Disc key={fileId} itemId={id} fileId={fileId} program={ready} source={source} startAt={Number(t ?? 0) || 0} />
      )}
    </View>
  );
}

function Disc({
  itemId,
  fileId,
  program,
  source,
  startAt,
}: {
  itemId: string;
  fileId: string;
  program: Program;
  source: DiscSource;
  startAt: number;
}) {
  const queryClient = useQueryClient();
  const download = source.local?.download;
  // A picture, clip or music file: as saved with the download, else the server's.
  const asset: AssetSource = useCallback(
    (name) => {
      const saved = download ? savedDiscAsset(download, name) : null;
      return saved
        ? { uri: saved }
        : { uri: serverUrl(`/api/discs/${fileId}/assets/${encodeURIComponent(name)}`), headers: serverHeaders() };
    },
    [fileId, download],
  );
  // A menu cell: as saved with the download, else from the server (prepared there); one a download hasn't got and
  // the server can't give is "Not downloaded.".
  const cellQuery = useCallback(
    (key: string) => ({
      queryKey: download
        ? ['disc-cell-on-phone', download.key, key]
        : ['get', '/api/discs/{fileId}/cells/{key}', { params: { path: { fileId, key } } }],
      queryFn: async (): Promise<MenuCell> => {
        const saved = download ? savedDiscCell(download, key) : null;
        if (saved) return saved;
        const { data, error } = await fetchClient
          .GET('/api/discs/{fileId}/cells/{key}', { params: { path: { fileId, key } } })
          .catch(() => ({ data: undefined, error: undefined }));
        if (!data) throw download ? new Error('Not downloaded.') : (error ?? new Error('This menu couldn’t be prepared.'));
        return data;
      },
    }),
    [fileId, download],
  );
  const [saved] = useState(() => parseSaved(program.state));
  const answers = useRef<Record<string, number>>(saved?.answers ?? {});
  const main = useMemo(() => program.mainTitle?.split(':').map(Number) ?? null, [program.mainTitle]);
  const mainVts = main?.[0] ?? 0;
  // The machine and where it starts, made together: the film, or for a disc without a main title its menu (first play,
  // then the intro).
  const [first] = useState(() => {
    const machine = new DvdMachine(program, { languages: getLocales().map((l) => l.languageTag) });
    if (main) {
      if (saved) machine.restore(saved);
      return { vm: machine, output: machine.playAt(main[0], main[1], startAt), intro: false };
    }
    return { vm: machine, output: machine.start(), intro: true };
  });
  const vm = first.vm;
  const [view, setView] = useState<{ output: Output; button: number; count: number; intro: boolean }>(() => ({
    output: first.output,
    button: first.vm.button,
    count: 0,
    intro: first.intro,
  }));
  const [failure, setFailure] = useState<string | null>(null);
  const { output, intro } = view;

  const show = useCallback(
    (next: Output, { endIntro = false } = {}) =>
      setView((v) => ({ output: next, button: vm.button, count: v.count + 1, intro: v.intro && !endIntro })),
    [vm],
  );

  const cellOf = useCallback(
    (key: string) => queryClient.fetchQuery({ ...cellQuery(key), staleTime: Infinity }),
    [queryClient, cellQuery],
  );

  /** The disc went in as in a player at some visit, so its registers are what its menus expect. */
  const entered = useRef(first.intro || (!!saved && saved.entered !== false));
  const save = useCallback(() => {
    const state: Saved = { ...vm.snapshot(), answers: answers.current, entered: entered.current };
    void saveDiscState(itemId, fileId, JSON.stringify(state));
  }, [vm, itemId, fileId]);

  const leave = useCallback(() => {
    void queryClient.invalidateQueries();
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/items/[id]', params: { id: itemId } });
  }, [queryClient, itemId]);

  /**
   * The intro is over (the disc's own menu): bring back what this user's last visit left, once (later choices on the
   * disc, like another audio track, must stay).
   */
  const restored = useRef(!first.intro);
  /** What was playing when the disc was first entered: its place, sound, subtitles and angle. */
  const watched = useRef<Snapshot | null>(null);
  const restore = useCallback(() => {
    if (restored.current) return;
    restored.current = true;
    if (watched.current) {
      vm.restore(watched.current);
      return;
    }
    if (saved) vm.restore(saved);
    if (!vm.rsm && main && program.position > 0) vm.setResume({ vts: main[0], pgcn: main[1], time: program.position });
  }, [vm, saved, main, program.position]);

  /**
   * The disc's menu couldn't be shown (a menu the server couldn't prepare, one a download hasn't got offline, a disc
   * that stops in its intro): its film plays instead, from where it was left (a download always has it), and the
   * problem is logged. Its end then leaves the disc (the menu would fail again); the Disc menu button tries again.
   */
  /** The film plays without the disc around it (Play, or a menu that failed): its end leaves. */
  const filmOnly = useRef(!first.intro);
  const toFilm = useCallback(
    (problem: string) => {
      if (!main) return false;
      reportProblem(fileId, problem);
      filmOnly.current = true;
      restore();
      const rsm = vm.rsm;
      const at = rsm && rsm.vts === main[0] && rsm.pgcn === main[1] ? rsm.time : program.position;
      show(vm.playAt(main[0], main[1], at), { endIntro: true });
      return true;
    },
    [fileId, main, restore, vm, program.position, show],
  );

  /**
   * The Disc menu button, `position` into a title. The first time, the disc goes in as in a player (first play, then
   * the intro): its menus can need what that sets, like a country. The place and the sound are brought back after it.
   */
  const toMenu = (position: number, isMain: boolean) => {
    filmOnly.current = false;
    if (entered.current) {
      show(vm.menuCall(position));
      save();
      return;
    }
    entered.current = true;
    const { sprm, rsm } = vm.snapshot();
    watched.current = {
      gprm: [],
      sprm: sprm.slice(0, 4), // sound, subtitles and angle: the rest is the disc's
      rsm: isMain ? { vts: vm.position.vts, pgcn: vm.position.pgcn, time: position } : rsm,
    };
    restored.current = false;
    steps.current = 0;
    const output = vm.start();
    setView((v) => ({ output, button: vm.button, count: v.count + 1, intro: true }));
  };

  // Fetch the main title set's menus meanwhile, so moving between them doesn't wait (a download has them).
  useEffect(() => {
    if (download) return;
    for (const language of program.titleSets[mainVts - 1]?.menus ?? []) {
      for (const menu of language.pgcs) {
        for (const c of menu.pgc.cells) {
          if (!c.key) continue;
          cellOf(c.key)
            .then((cell) => {
              if (cell.picture && !cell.picture.endsWith('.mp4')) {
                const { uri, headers } = asset(cell.picture);
                void Image.prefetch(uri, { headers });
              }
            })
            .catch(() => undefined);
        }
      }
    }
  }, [program, mainVts, cellOf, asset, download]);

  // The intro: run through what plays before the disc's menu, showing only menus that ask something.
  const steps = useRef(0);
  const run = useRef(0);
  // Each output is advanced once: the machine moves on, so doing it twice would skip what the disc shows next.
  const advanced = useRef<Output | null>(null);
  useEffect(() => {
    if (!intro || advanced.current === output) return;
    advanced.current = output;
    const token = ++run.current;
    const advance = async () => {
      if (++steps.current > INTRO_STEPS) {
        restore();
        show(vm.menu(mainVts, Menu.Root), { endIntro: true });
        return;
      }
      if (output.kind === 'title') {
        if (output.pgc.duration >= FILM) {
          restore();
          show(vm.menu(output.vts, Menu.Root), { endIntro: true });
        } else show(vm.titleEnded());
        return;
      }
      if (output.kind !== 'menu' || !output.cell.key) {
        if (output.kind === 'stop' && toFilm('the disc stopped in its intro')) return;
        show(output, { endIntro: true });
        return;
      }
      // A download without this intro menu (offline): passed by, like one that asks nothing.
      const key = output.cell.key;
      const cell = await cellOf(key).catch((e: unknown) => {
        if (download) return null;
        throw new Error(`menu ${key}: ${message(e, 'couldn’t be prepared')}`);
      });
      if (run.current !== token) return;
      const discMenu = output.vts === mainVts || (output.vts === 0 && isTitleMenu(vm));
      if (!cell && discMenu && toFilm(`intro: menu ${key} isn’t in the download`)) return;
      if (!cell?.highlights.length) {
        show(vm.cellEnded());
        return;
      }
      if (discMenu) {
        restore();
        show(vm.current(), { endIntro: true }); // the disc's menu: show it
        return;
      }
      // A menu in the intro (a country, a language): replay this user's answer, else let them answer.
      const answer = answers.current[output.cell.key];
      const button = buttonsFor(cell.highlights[0], true).find((b) => b.number === answer);
      if (button) show(vm.activate(button.number, button.command));
    };
    advance().catch((e) => {
      if (!toFilm(`intro: ${message(e, 'failed')}`)) setFailure(message(e, 'The disc’s menu couldn’t be prepared.'));
    });
  }, [intro, output, vm, cellOf, show, restore, mainVts, download, toFilm]);

  // The disc's navigation timer (SetNVTMR) runs while a title plays: when it's out, the disc jumps where it said.
  const timer = output.kind === 'title' && !intro ? vm.navigationTimer() : 0;
  useEffect(() => {
    if (timer <= 0) return;
    const id = setTimeout(() => show(vm.navigationTimerExpired()), timer * 1000);
    return () => clearTimeout(id);
  }, [timer, view.count, vm, show]);

  // A motion menu that plays itself again unchanged loops its clip in place.
  const loops = useMemo(() => output.kind === 'menu' && vm.loopsBack(), [output, vm]);

  const current = output.kind === 'menu' ? output : null;
  const cell = useQuery({
    ...cellQuery(current?.cell.key ?? ''),
    enabled: !!current?.cell.key,
    staleTime: Infinity,
    retry: download ? false : 1,
  });
  // A menu that can't be shown (after the intro, which handles its own): the film instead.
  useEffect(() => {
    if (intro || output.kind !== 'menu' || !output.cell.key) return;
    const key = output.cell.key;
    cellOf(key).catch((e: unknown) => toFilm(`menu ${key}: ${message(e, 'couldn’t be prepared')}`));
  }, [intro, output, cellOf, toFilm]);

  if (failure) return <Failure message={failure} onBack={leave} />;
  if (output.kind === 'stop')
    return (
      <Failure
        message="The disc stopped."
        onBack={leave}
        retry={{ label: 'Main menu', onPress: () => show(vm.menu(mainVts, Menu.Root), { endIntro: true }) }}
      />
    );

  if (output.kind === 'title') {
    if (intro) return <Loading />;
    const title = `${output.vts}:${output.pgcn}`;
    const onPhone = source.local && title === program.mainTitle ? source.local : null;
    if (source.local && !onPhone && !source.online)
      return (
        <Failure
          message="Not downloaded."
          onBack={leave}
          retry={{ label: 'Main menu', onPress: () => show(vm.menu(mainVts, Menu.Root), { endIntro: true }) }}
        />
      );
    return (
      <DiscTitle
        key={`${title}:${view.count}`}
        itemId={itemId}
        title={title}
        start={output.start}
        local={onPhone ?? undefined}
        playing={{
          audio: output.audio === null ? null : output.audio + 1,
          angle: output.angle,
          subtitle: output.subtitle,
          reportProgress: output.main,
          onTracks: ({ audio, angle, subtitle }) => {
            vm.setStreams({ audio: audio === null ? null : audio - 1, angle, subtitle });
            save();
          },
          onEnded: () => {
            save();
            if (filmOnly.current) leave();
            else show(vm.titleEnded());
          },
          onMenu: (position) => {
            toMenu(position, output.main);
          },
          onBack: (position) => {
            vm.setResume({ vts: output.vts, pgcn: output.pgcn, time: position });
            save();
            leave();
          },
        }}
        onBack={leave}
      />
    );
  }

  if (cell.isError && main) return <Loading />;
  if (cell.isError) return <Failure message={message(cell.error, 'This menu couldn’t be prepared.')} onBack={leave} />;
  const menuCell: MenuCell | undefined = cell.data;
  if (!menuCell || (intro && !menuCell.highlights.length)) return <Loading />;
  const video = output.vts === 0 ? program.vmg.menuVideo : program.titleSets[output.vts - 1]?.menuVideo;
  return (
    <MenuView
      key={`${output.vts}:${output.cell.key}`}
      asset={asset}
      round={view.count}
      loop={loops}
      output={output}
      cell={menuCell}
      widescreen={video?.widescreen ?? true}
      remembered={view.button}
      onActivate={(n, command) => {
        if (intro && output.cell.key) answers.current[output.cell.key] = n;
        show(vm.activate(n, command));
      }}
      onEnded={() => show(vm.cellEnded())}
      onBack={() => {
        save();
        leave();
      }}
      onRootMenu={() => {
        restore();
        show(vm.menu(mainVts, Menu.Root), { endIntro: true });
      }}
    />
  );
}

/** One of the disc's titles: its playback info, then the film player (the download's, for its main title). */
function DiscTitle({
  itemId,
  title,
  start,
  local,
  playing,
  onBack,
}: {
  itemId: string;
  title: string;
  start: number;
  /** The main title, downloaded: played from the phone. */
  local?: { download: Download; info: PlaybackInfo };
  playing: React.ComponentProps<typeof Player>['playing'];
  onBack: () => void;
}) {
  const info = $api.useQuery(
    'get',
    '/api/items/{id}/playback',
    { params: { path: { id: itemId }, query: { title } } },
    { staleTime: 0, enabled: !local },
  );
  if (local) return <Player info={local.info} start={start} local={local.download} playing={playing} />;
  if (info.isError) return <Failure message={message(info.error, 'This title can’t be played.')} onBack={onBack} />;
  if (!info.data) return <Loading />;
  return <Player info={info.data} start={start} playing={playing} />;
}

/** The disc's title menu (VMGM) counts as its own menu too: some discs have no title set menus. */
function isTitleMenu(vm: DvdMachine) {
  const menus = vm.program.vmg.menus.find((l) => l.language === vm.language) ?? vm.program.vmg.menus[0];
  const menu = menus?.pgcs[vm.position.pgcn - 1];
  return !!menu && menu.entry && menu.menuType === Menu.Title;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
});

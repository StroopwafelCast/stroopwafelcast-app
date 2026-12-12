# WorkManager 2.10 brings Room 2.6, whose keep rule leaves out the database's constructor: in R8's full mode that rule
# no longer keeps it, and WorkManager fails as the app starts (NoSuchMethodException: WorkDatabase_Impl.<init>).
-keep class * extends androidx.room.RoomDatabase { <init>(); }

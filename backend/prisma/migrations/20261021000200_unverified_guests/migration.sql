ALTER TABLE "User" ADD COLUMN "is_guest" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "guest_key" TEXT;
CREATE UNIQUE INDEX "User_guest_key_key" ON "User"("guest_key");
ALTER TABLE "Settlement" ADD COLUMN "recorded_by" TEXT;
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

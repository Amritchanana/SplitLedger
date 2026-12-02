ALTER TABLE "User" ADD COLUMN "verified_at" TIMESTAMP(3);
ALTER TABLE "Group" ADD COLUMN "invite_code" TEXT;
UPDATE "Group" SET "invite_code" = gen_random_uuid()::text;
ALTER TABLE "Group" ALTER COLUMN "invite_code" SET NOT NULL;
CREATE UNIQUE INDEX "Group_invite_code_key" ON "Group"("invite_code");
ALTER TABLE "GroupMember" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true, ADD COLUMN "alias" TEXT;
ALTER TABLE "Expense" ADD COLUMN "request_key" TEXT;
ALTER TABLE "Settlement" ADD COLUMN "request_key" TEXT;
CREATE UNIQUE INDEX "Expense_group_id_request_key_key" ON "Expense"("group_id", "request_key");
CREATE UNIQUE INDEX "Settlement_group_id_request_key_key" ON "Settlement"("group_id", "request_key");
CREATE INDEX "Expense_group_id_created_at_idx" ON "Expense"("group_id", "created_at");
CREATE INDEX "Settlement_group_id_created_at_idx" ON "Settlement"("group_id", "created_at");
-- NOT VALID preserves legacy rows for explicit review, while checking new writes.
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_valid_money" CHECK ("total_amount" > 0 AND "total_amount" <= 1000000000 AND abs("total_amount" * 100 - round("total_amount" * 100)) < 0.00001) NOT VALID;
ALTER TABLE "ExpenseSplit" ADD CONSTRAINT "ExpenseSplit_valid_money" CHECK ("share_amount" >= 0 AND "share_amount" <= 1000000000 AND abs("share_amount" * 100 - round("share_amount" * 100)) < 0.00001) NOT VALID;
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_valid_money" CHECK ("amount" > 0 AND "amount" <= 1000000000 AND abs("amount" * 100 - round("amount" * 100)) < 0.00001 AND "from_user" <> "to_user") NOT VALID;

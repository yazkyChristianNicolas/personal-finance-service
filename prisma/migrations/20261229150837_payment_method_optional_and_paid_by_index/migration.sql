-- AlterTable
ALTER TABLE "expenses" ALTER COLUMN "paymentMethodId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "expenses_paidByUserId_idx" ON "expenses"("paidByUserId");

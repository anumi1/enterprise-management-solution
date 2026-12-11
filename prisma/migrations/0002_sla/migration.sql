-- CreateEnum
CREATE TYPE "SlaStatus" AS ENUM ('ON_TRACK', 'AT_RISK', 'BREACHED', 'MET');

-- CreateTable
CREATE TABLE "sla_profiles" (
    "id" TEXT NOT NULL,
    "case_type" TEXT NOT NULL,
    "response_minutes" INTEGER NOT NULL,
    "resolution_minutes" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sla_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_tracking" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "response_due" TIMESTAMP(3) NOT NULL,
    "resolution_due" TIMESTAMP(3) NOT NULL,
    "first_response_at" TIMESTAMP(3),
    "status" "SlaStatus" NOT NULL DEFAULT 'ON_TRACK',
    "at_risk_at" TIMESTAMP(3),
    "breached_at" TIMESTAMP(3),
    "last_checked_at" TIMESTAMP(3),

    CONSTRAINT "sla_tracking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "sla_profiles_case_type_key" ON "sla_profiles"("case_type");

-- CreateIndex
CREATE UNIQUE INDEX "sla_tracking_case_id_key" ON "sla_tracking"("case_id");

-- CreateIndex
CREATE INDEX "sla_tracking_status_idx" ON "sla_tracking"("status");

-- AddForeignKey
ALTER TABLE "sla_tracking" ADD CONSTRAINT "sla_tracking_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_tracking" ADD CONSTRAINT "sla_tracking_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "sla_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


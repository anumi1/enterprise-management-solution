-- CreateEnum
CREATE TYPE "KbStatus" AS ENUM ('DRAFT', 'REVIEW', 'PUBLISHED');

-- CreateTable
CREATE TABLE "kb_articles" (
    "id" TEXT NOT NULL,
    "source_case_id" TEXT,
    "title" TEXT NOT NULL,
    "root_cause" TEXT NOT NULL,
    "resolution_steps" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "KbStatus" NOT NULL DEFAULT 'DRAFT',
    "author_id" TEXT NOT NULL,
    "reviewer_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "published_at" TIMESTAMP(3),
    "search_vector" tsvector,

    CONSTRAINT "kb_articles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "kb_articles_status_idx" ON "kb_articles"("status");

-- AddForeignKey
ALTER TABLE "kb_articles" ADD CONSTRAINT "kb_articles_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Full-text search index over KB articles
CREATE INDEX "kb_articles_search_vector_idx" ON "kb_articles" USING GIN ("search_vector");

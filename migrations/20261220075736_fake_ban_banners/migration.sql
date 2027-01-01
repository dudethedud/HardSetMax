-- CreateTable
CREATE TABLE "FakeBanBanner" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FakeBanBanner_pkey" PRIMARY KEY ("id")
);

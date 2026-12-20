-- Removes the fake ban's uploaded banners (owner asked for them removed, 2026-12-20;
-- docs/DECISIONS.md). Nothing else is touched.
/*
  Warnings:

  - You are about to drop the `FakeBanBanner` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropTable
DROP TABLE "FakeBanBanner";

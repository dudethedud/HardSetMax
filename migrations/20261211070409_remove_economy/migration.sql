-- Removes the economy's tables (owner approved deleting the data, 2026-12-11;
-- docs/DECISIONS.md). Nothing else is touched.
/*
  Warnings:

  - You are about to drop the `BlackjackGame` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `EconomyAccount` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `EconomySettings` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `InventoryItem` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `ShopRole` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropTable
DROP TABLE "BlackjackGame";

-- DropTable
DROP TABLE "EconomyAccount";

-- DropTable
DROP TABLE "EconomySettings";

-- DropTable
DROP TABLE "InventoryItem";

-- DropTable
DROP TABLE "ShopRole";

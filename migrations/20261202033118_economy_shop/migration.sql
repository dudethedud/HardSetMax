-- AlterTable
ALTER TABLE "EconomyAccount" ADD COLUMN     "title" TEXT;

-- CreateTable
CREATE TABLE "InventoryItem" (
    "userId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("userId","itemId")
);

-- CreateTable
CREATE TABLE "ShopRole" (
    "roleId" TEXT NOT NULL,
    "price" BIGINT NOT NULL,
    "blurb" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShopRole_pkey" PRIMARY KEY ("roleId")
);

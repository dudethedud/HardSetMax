-- AlterTable
ALTER TABLE "RepSettings" ADD COLUMN     "tagGuildIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

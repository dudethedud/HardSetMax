-- Removes the Christmas invite event's tables (owner approved deleting the data, 2026-11-29;
-- docs/DECISIONS.md). Nothing else is touched.
/*
  Warnings:

  - You are about to drop the `DisqualifiedInviter` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `InviteEventState` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `InviteFlag` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `InviteJoin` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `KnownMember` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `PersonalInvite` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropTable
DROP TABLE "DisqualifiedInviter";

-- DropTable
DROP TABLE "InviteEventState";

-- DropTable
DROP TABLE "InviteFlag";

-- DropTable
DROP TABLE "InviteJoin";

-- DropTable
DROP TABLE "KnownMember";

-- DropTable
DROP TABLE "PersonalInvite";

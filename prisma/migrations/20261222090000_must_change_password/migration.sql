-- Temporary passwords (additive). Existing users keep their password and are not affected.
ALTER TABLE "users" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

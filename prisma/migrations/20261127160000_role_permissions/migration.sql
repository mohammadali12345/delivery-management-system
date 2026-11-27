-- Editable role permissions (additive). A role without a row keeps the code defaults.
CREATE TABLE "role_permission_sets" (
    "role" "Role" NOT NULL,
    "permissions" TEXT[],
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "role_permission_sets_pkey" PRIMARY KEY ("role")
);

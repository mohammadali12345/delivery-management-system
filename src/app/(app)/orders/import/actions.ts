"use server";

import { revalidatePath } from "next/cache";
import { ForbiddenError, getActor } from "@/server/auth/guard";
import { commitImport, ImportFileError, previewImport } from "@/server/modules/orders/import";

async function fileFrom(form: FormData) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new ImportFileError("Choose a file to import");
  return { fileName: file.name, bytes: Buffer.from(await file.arrayBuffer()), merchantId: (form.get("merchantId") as string) || null };
}

async function guarded<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    return { ok: true, data: await fn() };
  } catch (e) {
    if (e instanceof ImportFileError) return { ok: false, error: e.message };
    if (e instanceof ForbiddenError) return { ok: false, error: "You are not allowed to import orders" };
    throw e;
  }
}

export async function previewImportAction(form: FormData) {
  const actor = await getActor();
  if (!actor) return { ok: false as const, error: "Your session has expired — sign in again" };
  return guarded(async () => previewImport(actor, await fileFrom(form)));
}

export async function commitImportAction(form: FormData) {
  const actor = await getActor();
  if (!actor) return { ok: false as const, error: "Your session has expired — sign in again" };
  const r = await guarded(async () => commitImport(actor, { ...(await fileFrom(form)), idempotencyKey: String(form.get("key") ?? "") }));
  if (r.ok) revalidatePath("/orders");
  return r;
}

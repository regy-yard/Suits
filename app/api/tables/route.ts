import { createHostedTable, statusOf } from "../../../server/tables.ts";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    return Response.json(await createHostedTable(body ?? {}));
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not create table" },
      { status: statusOf(error) },
    );
  }
}

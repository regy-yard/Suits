import { publicLobby, statusOf } from "../../../../server/tables.ts";

export async function GET(_request: Request, context: { params: Promise<{ invite: string }> }) {
  try {
    const { invite } = await context.params;
    return Response.json(await publicLobby(invite));
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "No table for that link" },
      { status: statusOf(error) },
    );
  }
}

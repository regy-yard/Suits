"use client";

import { use } from "react";
import { App } from "../../../client/src/App";

export default function TablePage({ params }: { params: Promise<{ invite: string }> }) {
  const { invite } = use(params);
  return <App initialInvite={decodeURIComponent(invite)} />;
}

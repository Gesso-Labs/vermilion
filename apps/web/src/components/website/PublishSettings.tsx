"use client";

import type { PublishConnection } from "@design-studio/workspace";
import { useEffect, useState } from "react";
import { disconnectPublish, getPublishConnection } from "@/lib/api";
import { errorMessage } from "../workspace/WorkspaceContext";
import { ConnectView } from "./PublishButton";
import "./publish.css";

/** Settings: the Vercel account websites publish to (connect with a token, or disconnect). */
export function PublishSettings() {
	const [connection, setConnection] = useState<PublishConnection | null>(null);
	const [error, setError] = useState<string | null>(null);
	useEffect(() => {
		getPublishConnection().then(setConnection, (err: unknown) => setError(errorMessage(err)));
	}, []);

	if (error) return <p className="vm-inline-error">{error}</p>;
	if (!connection) return <p className="vm-detail-text">Checking…</p>;
	if (!connection.set) return <ConnectView compact onConnected={setConnection} />;
	return (
		<div className="pub-settings">
			<span className="vm-detail-text" data-testid="publish-account">
				Websites publish to Vercel as {connection.user}
				{connection.team ? ` (team ${connection.team})` : ""}. The token is saved on this computer.
			</span>
			<button
				type="button"
				className="vm-btn is-ghost is-small"
				onClick={() => disconnectPublish().then(setConnection, (err: unknown) => setError(errorMessage(err)))}
			>
				Disconnect
			</button>
		</div>
	);
}

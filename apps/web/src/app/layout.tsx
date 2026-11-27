import type { Metadata } from "next";
import type { ReactNode } from "react";
import "codemirror/lib/codemirror.css";
import "codemirror/theme/material-darker.css";
import "./globals.css";

export const metadata: Metadata = {
	title: "Vermilion",
	description: "Design it. Build it. One open-source studio, with the AI agent you already use.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				<link rel="preconnect" href="https://fonts.googleapis.com" />
				<link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
				{/* UI and display faces (--font-ui, --font-display). The engine loads the design fonts itself. */}
				<link
					rel="stylesheet"
					crossOrigin="anonymous"
					href="https://fonts.googleapis.com/css2?family=Inter:wght@400..700&family=Unbounded:wght@400..700&display=swap"
				/>
			</head>
			<body>{children}</body>
		</html>
	);
}

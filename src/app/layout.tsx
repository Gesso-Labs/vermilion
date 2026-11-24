import type { Metadata } from "next";
import type { ReactNode } from "react";
import "codemirror/lib/codemirror.css";
import "codemirror/theme/material-darker.css";
import "./globals.css";

export const metadata: Metadata = {
	title: "Design Studio",
	description: "An HTML/CSS design studio with an omp-powered design agent.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html lang="en">
			<head>
				<link rel="preconnect" href="https://fonts.googleapis.com" />
				<link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
			</head>
			<body>{children}</body>
		</html>
	);
}

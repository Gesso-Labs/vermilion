import type { Metadata } from "next";
import { ProjectEditor } from "@/components/workspace/ProjectEditor";

// The project name replaces this once it has loaded.
export const metadata: Metadata = { title: "Vermilion" };

export default async function EditorPage({ params }: { params: Promise<{ workspace: string; project: string }> }) {
	const { workspace, project } = await params;
	return <ProjectEditor workspaceId={workspace} projectId={project} />;
}

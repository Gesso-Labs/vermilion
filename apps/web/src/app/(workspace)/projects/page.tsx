import type { Metadata } from "next";
import { ProjectsPage } from "@/components/workspace/ProjectsPage";

export const metadata: Metadata = { title: "All projects · Vermilion" };

export default function AllProjects() {
	return <ProjectsPage />;
}

# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Monorepo layout: `apps/web`, `apps/agent-server`, `packages/editor-engine`, `packages/protocol`, `packages/document`.
- `packages/protocol`: versioned, validated message schemas between the studio and the agent server. The studio refuses to talk to an agent server with a different protocol version.
- `packages/document`: versioned project file format (v2: pages of artboards) with automatic migration of v1 files.
- Unit tests, Biome linting and formatting, and GitHub Actions CI.
- Open-source project files: license, contributing guide, code of conduct, security policy, issue and pull request templates, roadmap and architecture docs.

### Changed

- The editor engine is now strict TypeScript.
- The agent server accepts the studio from any `localhost` port by default (`STUDIO_ORIGINS` pins explicit origins).

## [0.1.0] - 2026-11-25

### Added

- HTML/CSS design studio: canvas with shapes, text, images, vectors and HTML blocks; layers, properties and live code panels; undo/redo; autosave; PNG/JPG/SVG/HTML export.
- Design agent built on the omp SDK with design tools for reading, rendering, editing, arranging and quality-checking designs, and for finding and placing real product photos.

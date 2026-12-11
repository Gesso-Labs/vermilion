"use client";

import { useEffect, useRef } from "react";

export interface ImageTrailRevealProps {
	/** The image on top (what the visitor sees first). Same-origin URL (public/), e.g. "/images/raw.jpg". */
	top: string;
	/** The image revealed under the pointer's trail. Same aspect ratio as `top`. */
	reveal: string;
	/** Brush radius as a share of the shorter side. Default 0.12. */
	radius?: number;
	/** How fast the trail fades: 0.9 (fast) … 0.99 (slow). Default 0.965. */
	decay?: number;
	className?: string;
	/** Describes the image (the canvas is one image to assistive tech). */
	label: string;
}

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main() { uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

// Trail pass: the previous trail, faded, plus a soft brush along the pointer's latest segment.
const TRAIL = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D prev; uniform vec2 a; uniform vec2 b; uniform float radius; uniform float decay; uniform float aspect; uniform float strength;
float segment(vec2 p, vec2 a, vec2 b) {
	vec2 pa = p - a, ba = b - a;
	float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
	return length(pa - ba * h);
}
void main() {
	vec2 s = vec2(aspect, 1.0);
	float d = segment(uv * s, a * s, b * s);
	float brush = smoothstep(radius, radius * 0.2, d) * strength;
	float value = max(0.0, texture(prev, uv).r * decay - 0.004); // the subtraction lets 8-bit values reach 0
	color = vec4(min(1.0, value + brush), 0.0, 0.0, 1.0);
}`;

// Composite pass: cover-fit both images and mix them by the trail, with a little wobble at the edge.
const COMPOSITE = `#version 300 es
precision highp float;
in vec2 uv; out vec4 color;
uniform sampler2D trail; uniform sampler2D topImage; uniform sampler2D revealImage; uniform vec2 cover; uniform float time;
void main() {
	vec2 st = (uv - 0.5) * cover + 0.5;
	st.y = 1.0 - st.y;
	float t = texture(trail, uv).r;
	float edge = smoothstep(0.15, 0.55, t + 0.06 * sin(uv.y * 40.0 + time * 2.0) * t);
	vec2 wobble = vec2(sin(uv.y * 20.0 + time), cos(uv.x * 20.0 + time)) * 0.004 * t;
	color = mix(texture(topImage, st), texture(revealImage, st + wobble), edge);
}`;

function compile(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram | null {
	const program = gl.createProgram();
	for (const [type, source] of [
		[gl.VERTEX_SHADER, vert],
		[gl.FRAGMENT_SHADER, frag],
	] as const) {
		const shader = gl.createShader(type);
		if (!shader) return null;
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
			console.warn(gl.getShaderInfoLog(shader));
			return null;
		}
		gl.attachShader(program, shader);
		gl.deleteShader(shader);
	}
	gl.linkProgram(program);
	return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error(`Couldn't load ${src}`));
		img.src = src;
	});
}

/**
 * Two stacked images: moving the pointer paints a soft trail that reveals the second image, and the trail fades
 * back. WebGL2 with a ping-pong trail buffer (each frame: previous trail × decay + the pointer's latest segment),
 * then a composite that mixes the images by it. Off-screen it stops; without WebGL, on touch-only devices and under
 * reduced motion it shows the top image as a plain <img>.
 */
export function ImageTrailReveal({ top, reveal, radius = 0.12, decay = 0.965, className = "", label }: ImageTrailRevealProps) {
	const host = useRef<HTMLDivElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);

	useEffect(() => {
		const el = host.current;
		const c = canvas.current;
		if (!el || !c || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
		const gl = c.getContext("webgl2", { premultipliedAlpha: false, antialias: false });
		if (!gl) return;
		let disposed = false;
		let frame = 0;
		let visible = true;
		const cleanup: (() => void)[] = [];

		void Promise.all([loadImage(top), loadImage(reveal)]).then(([topImg, revealImg]) => {
			if (disposed) return;
			const trailProgram = compile(gl, VERT, TRAIL);
			const compositeProgram = compile(gl, VERT, COMPOSITE);
			if (!trailProgram || !compositeProgram) return;

			const quad = gl.createBuffer();
			gl.bindBuffer(gl.ARRAY_BUFFER, quad);
			gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
			const texture = (source: HTMLImageElement | null, w = 1, h = 1) => {
				const t = gl.createTexture();
				gl.bindTexture(gl.TEXTURE_2D, t);
				if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
				else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
				return t;
			};
			const topTex = texture(topImg);
			const revealTex = texture(revealImg);
			// Two trail buffers at quarter resolution: read one, write the other, swap.
			let buffers: { tex: WebGLTexture; fbo: WebGLFramebuffer }[] = [];
			const resize = () => {
				const dpr = Math.min(window.devicePixelRatio || 1, 2);
				c.width = Math.round(el.clientWidth * dpr);
				c.height = Math.round(el.clientHeight * dpr);
				for (const b of buffers) {
					gl.deleteTexture(b.tex);
					gl.deleteFramebuffer(b.fbo);
				}
				buffers = [0, 1].map(() => {
					const tex = texture(null, Math.max(1, c.width >> 2), Math.max(1, c.height >> 2));
					const fbo = gl.createFramebuffer();
					gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
					gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
					return { tex, fbo };
				});
			};
			resize();
			const ro = new ResizeObserver(resize);
			ro.observe(el);

			const pointer = { a: [-9, -9], b: [-9, -9], strength: 0 };
			const move = (e: PointerEvent) => {
				const r = el.getBoundingClientRect();
				pointer.a = pointer.b[0] === -9 ? [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height] : pointer.b;
				pointer.b = [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height];
				pointer.strength = 1;
			};
			const leave = () => {
				pointer.b = [-9, -9];
			};
			el.addEventListener("pointermove", move);
			el.addEventListener("pointerleave", leave);
			const io = new IntersectionObserver(([entry]) => {
				visible = entry?.isIntersecting ?? true;
				if (visible && !frame) frame = requestAnimationFrame(render);
			});
			io.observe(el);

			const draw = (program: WebGLProgram) => {
				gl.useProgram(program);
				const loc = gl.getAttribLocation(program, "p");
				gl.bindBuffer(gl.ARRAY_BUFFER, quad);
				gl.enableVertexAttribArray(loc);
				gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
				gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			};
			const start = performance.now();
			let read = 0;
			const render = (): void => {
				if (!visible || disposed) {
					frame = 0;
					return;
				}
				const [src, dst] = [buffers[read], buffers[1 - read]];
				if (!src || !dst) return;
				// Trail pass.
				gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
				gl.viewport(0, 0, Math.max(1, c.width >> 2), Math.max(1, c.height >> 2));
				gl.useProgram(trailProgram);
				gl.activeTexture(gl.TEXTURE0);
				gl.bindTexture(gl.TEXTURE_2D, src.tex);
				gl.uniform1i(gl.getUniformLocation(trailProgram, "prev"), 0);
				gl.uniform2fv(gl.getUniformLocation(trailProgram, "a"), pointer.a);
				gl.uniform2fv(gl.getUniformLocation(trailProgram, "b"), pointer.b);
				gl.uniform1f(gl.getUniformLocation(trailProgram, "radius"), radius);
				gl.uniform1f(gl.getUniformLocation(trailProgram, "decay"), decay);
				gl.uniform1f(gl.getUniformLocation(trailProgram, "aspect"), c.width / c.height);
				gl.uniform1f(gl.getUniformLocation(trailProgram, "strength"), pointer.strength);
				draw(trailProgram);
				pointer.a = pointer.b;
				pointer.strength = 0;
				read = 1 - read;
				// Composite pass.
				gl.bindFramebuffer(gl.FRAMEBUFFER, null);
				gl.viewport(0, 0, c.width, c.height);
				gl.useProgram(compositeProgram);
				const units: [string, WebGLTexture][] = [
					["trail", dst.tex],
					["topImage", topTex],
					["revealImage", revealTex],
				];
				units.forEach(([name, tex], i) => {
					gl.activeTexture(gl.TEXTURE0 + i);
					gl.bindTexture(gl.TEXTURE_2D, tex);
					gl.uniform1i(gl.getUniformLocation(compositeProgram, name), i);
				});
				const canvasAspect = c.width / c.height;
				const imageAspect = topImg.naturalWidth / topImg.naturalHeight;
				const cover = canvasAspect > imageAspect ? [1, imageAspect / canvasAspect] : [canvasAspect / imageAspect, 1];
				gl.uniform2fv(gl.getUniformLocation(compositeProgram, "cover"), cover);
				gl.uniform1f(gl.getUniformLocation(compositeProgram, "time"), (performance.now() - start) / 1000);
				draw(compositeProgram);
				frame = requestAnimationFrame(render);
			};
			c.dataset.ready = "true";
			frame = requestAnimationFrame(render);
			cleanup.push(() => {
				ro.disconnect();
				io.disconnect();
				el.removeEventListener("pointermove", move);
				el.removeEventListener("pointerleave", leave);
				for (const b of buffers) {
					gl.deleteTexture(b.tex);
					gl.deleteFramebuffer(b.fbo);
				}
				gl.deleteTexture(topTex);
				gl.deleteTexture(revealTex);
				gl.deleteBuffer(quad);
				gl.deleteProgram(trailProgram);
				gl.deleteProgram(compositeProgram);
			});
		});
		return () => {
			disposed = true;
			cancelAnimationFrame(frame);
			for (const fn of cleanup) fn();
		};
	}, [top, reveal, radius, decay]);

	return (
		<div ref={host} role="img" aria-label={label} className={`relative overflow-hidden ${className}`}>
			{/* The still the canvas replaces once WebGL is ready (and the whole effect where it can't run). */}
			<img src={top} alt="" className="absolute inset-0 size-full object-cover" />
			<canvas ref={canvas} className="absolute inset-0 size-full opacity-0 transition-opacity duration-500 data-[ready]:opacity-100" />
		</div>
	);
}

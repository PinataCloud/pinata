// The repo has no React runtime to render a hook with, so the four hooks useUpload uses are plain
// functions here: its own code (upload, the chunk loop) runs for real, on one render.
// (react is an optional peer dependency: not installed here, so the mock is virtual)
jest.mock(
	"react",
	() => ({
		useState: (initial: unknown) => [
			typeof initial === "function" ? initial() : initial,
			jest.fn(),
		],
		useRef: (initial: unknown) => ({ current: initial }),
		useCallback: (fn: unknown) => fn,
		useEffect: jest.fn(),
	}),
	{ virtual: true },
);

import { useUpload } from "../../src/react/hooks/useUpload";

const createUrl = "https://uploads.test/v3/files";
const largeSize = 94371841; // just over the 90 MiB threshold, so it is a resumable upload

describe("useUpload().upload for a large file", () => {
	const originalFetch = global.fetch;
	let largeFile: File;
	beforeAll(() => {
		largeFile = new File([new ArrayBuffer(largeSize)], "large.bin");
	});
	afterEach(() => {
		global.fetch = originalFetch;
	});

	// Answers the creation request with `creation` and every request after it with a 500, which
	// the hook turns into its error: these tests are about what happens at creation
	const serve = (creation: Response) => {
		const calls: { method: string; url: string }[] = [];
		global.fetch = jest.fn(async (url: string, init: RequestInit) => {
			calls.push({ method: init.method as string, url });
			return calls.length === 1
				? creation
				: new Response("stop", { status: 500 });
		}) as unknown as typeof fetch;
		return calls;
	};
	const settle = () => new Promise((resolve) => setImmediate(resolve));

	it("is told the upload's URL once the server has taken the upload, before any byte is sent", async () => {
		const calls = serve(
			new Response(null, {
				status: 201,
				headers: { Location: "https://uploads.test/v3/files/id/large.bin" },
			}),
		);
		const told: { url: string; requestsSoFar: number }[] = [];

		await useUpload().upload(largeFile, "private", createUrl, {
			onUploadUrl: (url) => {
				told.push({ url, requestsSoFar: calls.length });
			},
		});
		await settle();

		expect(told).toEqual([
			{ url: "https://uploads.test/v3/files/id/large.bin", requestsSoFar: 1 },
		]);
		expect(calls[1]).toEqual({
			method: "PATCH",
			url: "https://uploads.test/v3/files/id/large.bin",
		});
	});

	it("resolves a relative Location against the creation URL, for the callback and for the chunks", async () => {
		const calls = serve(
			new Response(null, {
				status: 201,
				headers: { Location: "/v3/files/id/large.bin" },
			}),
		);
		const onUploadUrl = jest.fn();

		await useUpload().upload(largeFile, "private", createUrl, { onUploadUrl });
		await settle();

		expect(onUploadUrl).toHaveBeenCalledWith(
			"https://uploads.test/v3/files/id/large.bin",
		);
		expect(calls[1].url).toBe("https://uploads.test/v3/files/id/large.bin");
	});

	it("never fails the upload when the callback throws or rejects", async () => {
		for (const onUploadUrl of [
			() => {
				throw new Error("storage is full");
			},
			() => Promise.reject(new Error("storage is full")),
		]) {
			const calls = serve(
				new Response(null, {
					status: 201,
					headers: { Location: "https://uploads.test/v3/files/id/large.bin" },
				}),
			);

			await useUpload().upload(largeFile, "private", createUrl, {
				onUploadUrl,
			});
			await settle();

			// The chunks were sent all the same
			expect(calls.map((c) => c.method)).toContain("PATCH");
		}
	});

	it("does not call it when the server refuses to start the upload", async () => {
		serve(
			new Response("no", {
				status: 409,
				headers: { Location: "https://uploads.test/v3/files/id/large.bin" },
			}),
		);
		const onUploadUrl = jest.fn();

		await useUpload().upload(largeFile, "private", createUrl, { onUploadUrl });
		await settle();

		expect(onUploadUrl).not.toHaveBeenCalled();
	});

	it("does not call it for a file that is sent in one request", async () => {
		global.fetch = jest.fn(async () =>
			Response.json({ data: { id: "f", cid: "bafy" } }),
		) as unknown as typeof fetch;
		const onUploadUrl = jest.fn();

		await useUpload().upload(new File(["x"], "x.txt"), "private", createUrl, {
			onUploadUrl,
		});
		await settle();

		expect(onUploadUrl).not.toHaveBeenCalled();
	});
});

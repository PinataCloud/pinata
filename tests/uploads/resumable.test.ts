import { sendResumable } from "../../src/core/functions/uploads/resumable";
import { NetworkError } from "../../src/utils/custom-errors";

describe("sendResumable", () => {
	const originalFetch = global.fetch;
	afterEach(() => {
		global.fetch = originalFetch;
	});

	it("tells onAccepted the URL the server gave the new upload, before any byte is sent", async () => {
		const url = "https://uploads.test/v3/files/id/a.txt";
		const calls: string[] = [];
		global.fetch = jest.fn(async (_url: string, init: RequestInit) => {
			calls.push(init.method as string);
			return new Response(null, { status: 201, headers: { Location: url } });
		}) as unknown as typeof fetch;
		const told: { url: string; requestsSoFar: number }[] = [];

		await sendResumable(
			"https://uploads.test/v3/files",
			{},
			new File([], "a.txt"),
			"filename YQ==",
			{ onAccepted: (u) => told.push({ url: u, requestsSoFar: calls.length }) },
		);

		expect(told).toEqual([{ url, requestsSoFar: 1 }]);
	});

	describe("the server's answer to the creation request", () => {
		const createUrl = "https://uploads.test/v3/files";
		// A small file, whose bytes follow the creation request in one PATCH
		const send = (onAccepted: (url: string) => void) =>
			sendResumable(createUrl, {}, new File(["a"], "a.txt"), "filename YQ==", {
				onAccepted,
			});
		const serve = (creation: Response) => {
			const calls: { method: string; url: string }[] = [];
			global.fetch = jest.fn(async (url: string, init: RequestInit) => {
				calls.push({ method: init.method as string, url });
				return init.method === "POST"
					? creation
					: new Response(null, {
							status: 204,
							headers: { "Upload-Offset": "1" },
						});
			}) as unknown as typeof fetch;
			return calls;
		};

		it.each([409, 403, 429, 500])(
			"refuses a %i even when it carries a Location: the upload is not accepted, nothing is sent",
			async (status) => {
				const calls = serve(
					new Response(JSON.stringify({ error: { message: "no" } }), {
						status,
						headers: { Location: "https://uploads.test/v3/files/id/a.txt" },
					}),
				);
				const onAccepted = jest.fn();

				const error = await send(onAccepted).catch((e) => e);

				expect(error).toBeInstanceOf(Error);
				expect(error.statusCode).toBe(status);
				expect(onAccepted).not.toHaveBeenCalled();
				expect(calls.map((c) => c.method)).toEqual(["POST"]);
			},
		);

		it("resolves a relative Location against the creation URL, for the callback and for every request that follows", async () => {
			const calls = serve(
				new Response(null, {
					status: 201,
					headers: { Location: "/v3/files/id/a.txt" },
				}),
			);
			const told: string[] = [];

			await send((url) => told.push(url));

			expect(told).toEqual(["https://uploads.test/v3/files/id/a.txt"]);
			expect(calls).toEqual([
				{ method: "POST", url: createUrl },
				{ method: "PATCH", url: "https://uploads.test/v3/files/id/a.txt" },
			]);
		});

		it("leaves an absolute Location as the server gave it", async () => {
			const calls = serve(
				new Response(null, {
					status: 201,
					headers: { Location: "https://tus.uploads.test/v3/files/id/a.txt" },
				}),
			);
			const told: string[] = [];

			await send((url) => told.push(url));

			expect(told).toEqual(["https://tus.uploads.test/v3/files/id/a.txt"]);
			expect(calls[1].url).toBe("https://tus.uploads.test/v3/files/id/a.txt");
		});

		it("rejects a Location that is not a URL, without telling the callback", async () => {
			serve(
				new Response(null, { status: 201, headers: { Location: "http://" } }),
			);
			const onAccepted = jest.fn();

			const error = await send(onAccepted).catch((e) => e);

			expect(error).toBeInstanceOf(NetworkError);
			expect(error.message).toContain("Upload URL");
			expect(onAccepted).not.toHaveBeenCalled();
		});
	});

	it("tells onAccepted the URL of the upload it continues", async () => {
		const resumeUrl = "https://uploads.test/v3/files/id/a.txt";
		global.fetch = jest.fn(
			async () =>
				new Response(null, { status: 200, headers: { "Upload-Offset": "1" } }),
		) as unknown as typeof fetch;
		const onAccepted = jest.fn();

		await sendResumable(
			"https://uploads.test/v3/files/id",
			{},
			new File(["a"], "a.txt"),
			"filename YQ==",
			{ resumeUrl, onAccepted },
		);

		expect(onAccepted).toHaveBeenCalledTimes(1);
		expect(onAccepted).toHaveBeenCalledWith(resumeUrl);
	});

	it("keeps the Retry-After of a lookup that can't say where the upload to continue stands", async () => {
		const resumeUrl = "https://uploads.test/v3/files/id/name";
		global.fetch = jest.fn(
			async () =>
				new Response(null, { status: 503, headers: { "Retry-After": "60" } }),
		) as unknown as typeof fetch;

		const error = await sendResumable(
			"https://uploads.test/v3/files/id",
			{},
			new File(["a"], "a.txt"),
			"filename YQ==",
			{ inline: true, resumeUrl },
		).catch((e) => e);

		expect(error).toBeInstanceOf(NetworkError);
		expect(error.statusCode).toBe(503);
		expect(error.details.metadata).toMatchObject({
			uploadUrl: resumeUrl,
			retryAfterMs: 60_000,
		});
	});
});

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

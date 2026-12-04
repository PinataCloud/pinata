import { PinataMetadata } from "./";

export type CidVersion = "v0" | "v1";

export type UploadResponse = {
	id: string;
	name: string;
	cid: string;
	size: number;
	created_at: string;
	number_of_files: number;
	mime_type: string;
	group_id: string | null;
	keyvalues: {
		[key: string]: string;
	};
	vectorized: boolean;
	network: string;
};

export type UploadOptions = {
	metadata?: PinataMetadata;
	//pinType?: "async" | "sync" | "cidOnly";
	keys?: string;
	groupId?: string;
	vectorize?: boolean;
	url?: string;
	streamable?: boolean;
	peerAddresses?: string[];
	car?: boolean;
	/**
	 * CID version "v1" or "v0" (defaults to v1 if falsy)
	 */
	cid_version?: CidVersion;
	/**
	 * Unix timestamp (in seconds) when the file should expire (must be in the future)
	 */
	expires_at?: number;
	/**
	 * Resumable uploads (files over 90 MiB) only. Defaults to true: wait until the server
	 * has registered the file, then return it. With false, return once the bytes are
	 * stored: the response holds only `size`, `network` and the CID the server sent with
	 * the last chunk (empty if none), and registration can still fail. Not allowed with
	 * `vectorize`.
	 */
	waitForCid?: boolean;
	/**
	 * Resumable uploads (files over 90 MiB) only. Called once, with the upload's URL, as soon
	 * as the server has accepted the upload (it answered the creation request with a success
	 * and a `Location`; a relative one is resolved against the creation URL) and before any
	 * byte is sent. Keep the URL to follow the upload from another page load or process, e.g.
	 * after the page was refreshed while the upload waited to be registered. Not called for a
	 * file of 90 MiB or less, which is sent in one request and has no such URL, nor when the
	 * server refuses to start the upload. What the callback throws, or rejects with, is
	 * ignored: it never fails the upload.
	 *
	 * What `HEAD` on that URL answers depends on the server behind it:
	 * - A server that registers the file after its last byte answers `Upload-Status`:
	 *   `receiving`, `processing`, `ready` or `failed` (with `Upload-Error` when it says why).
	 *   The file can be looked up once it is `ready`; `Upload-Cid` holds its CID then.
	 * - The older server registers the file with the last chunk and sends no `Upload-Status`.
	 *   It answers `Upload-Offset` and `Upload-Length`: the upload is complete, and registered,
	 *   when they are equal. Do not take a missing `Upload-Status` for "complete" while
	 *   `Upload-Offset` is below `Upload-Length`: the bytes are still arriving.
	 *
	 * A `404` or `410` means the server no longer has the upload.
	 */
	onUploadUrl?: (url: string) => void | Promise<void>;
};

/** The upload limits of the account (see `upload.limits()`). */
export type UploadLimits = {
	/**
	 * The most files one folder can hold: 30,000 unless the account has its own limit. A
	 * folder upload with more files is refused before any file is sent; a new path sent into
	 * a folder that holds as many is refused with 413 (a path the folder already has can
	 * still be replaced).
	 */
	folder_max_files: number;
};

/** A file of a folder upload and its path in the folder, e.g. `photos/2024/a.jpg`. */
export type FolderEntry = {
	path: string;
	file: File;
};

/** What happened to one file of a folder upload. */
export type FolderUploadEvent = {
	/**
	 * `start`: an attempt is about to send the file's bytes, or to continue its upload; at
	 * most once per attempt. None on an attempt that only checks the registration again,
	 * nor on one made while waiting for an earlier upload of the path
	 * (`waitingForPreviousUpload`) that the server refuses: such an attempt asks for the
	 * upload without the file's bytes, and its `start` comes once the server takes it,
	 * before the bytes are sent. So a file's `start` events may skip attempt numbers.
	 * `sent`: the server has every byte of the file and is registering it (it may take
	 * seconds to minutes: the server is processing the file), then `complete`, `retry` or
	 * `error`. Again on each attempt, also on one that only checks the registration.
	 * `complete`: the file is registered in the folder.
	 * `retry`: an attempt failed and the file will be sent again after `delayMs`, or, with
	 * `waitingForOnline`, once the browser is back online.
	 * `error`: the file failed for good; the upload goes on with the other files.
	 */
	type: "start" | "sent" | "complete" | "retry" | "error";
	/** The file's position in the files given: tells files apart whatever their path */
	index: number;
	/** The file's path in the folder, folder name included */
	path: string;
	size: number;
	/** 1 for the first attempt; 0 for a file refused before it was sent */
	attempt: number;
	/**
	 * `complete`: the file's own CID. Empty in the rare case the server registered the file
	 * as an earlier folder without returning the file's own CID.
	 */
	cid?: string;
	/** `retry` and `error`: why the attempt failed */
	error?: Error;
	/** `retry`: how long until the next attempt (0 with `waitingForOnline`) */
	delayMs?: number;
	/**
	 * `retry`: the browser is offline (navigator.onLine is false). The next attempt starts
	 * when it is back online, however long that takes, and this one is not counted against
	 * `retries`. Cancel with `signal` to give up sooner.
	 */
	waitingForOnline?: boolean;
	/**
	 * `retry`: the server is still finishing an earlier upload of the same path (one cancelled
	 * after its last byte was sent, say) and refuses a new one until then (HTTP 409). The
	 * next attempt starts after `delayMs` (the server's `Retry-After`, if longer than the
	 * backoff), and this one is not counted against `retries`, for as long as the server may
	 * take to register a file of this size (10 minutes plus 5 per GiB); after that, the
	 * refusal counts as any other. From the first such refusal until the server takes the
	 * upload, each attempt asks for it without the file's bytes (no `start`, see `type`) and
	 * sends them once taken, so the bytes are sent once more however long the wait. Cancel
	 * with `signal` to give up sooner.
	 */
	waitingForPreviousUpload?: boolean;
	/** Files registered so far */
	completed: number;
	/** Files that failed for good so far */
	failed: number;
	total: number;
};

/** The upload options without those folder uploads refuse */
export type FolderUploadOptions = Omit<
	UploadOptions,
	| "url"
	| "vectorize"
	| "car"
	| "streamable"
	| "peerAddresses"
	| "waitForCid"
	| "onUploadUrl"
> & {
	/**
	 * How many files send their bytes at the same time. Defaults to 4. Files whose bytes are
	 * stored wait for the server to register them without holding one of these; at most
	 * 8 times as many files (32 by default) are under way at once, sending or waiting.
	 */
	concurrency?: number;
	/**
	 * How many times a file is sent again after a transient failure (no answer, 408, 409,
	 * 423, 425, 429 or 5xx), after a growing pause or the one the server asks for (Retry-After,
	 * up to 5 minutes). Attempts that fail while the browser is offline do not count: the
	 * next one waits until it is back online. Defaults to 3. Also how many times the final
	 * sync of the folder is sent again, except while the server is rate limited (429, or a
	 * 5xx saying so): that waits up to 5 minutes in all without counting.
	 */
	retries?: number;
	/** Called for every file event, in order for each file. What it throws is ignored. */
	onProgress?: (event: FolderUploadEvent) => void;
	/**
	 * The folder to upload into (a UUID). Defaults to a new one. Pass the `folderId` of a
	 * FolderUploadError with its failed files to send them again into the same folder; a
	 * file with a path already in the folder replaces it. The SDK first asks whether the
	 * folder exists (one request for its file record): if it does, every file is sent at
	 * once. If it doesn't, or that can't be told, one file creates it first, as for a new
	 * folder.
	 */
	folderId?: string;
	/**
	 * Cancels the upload: requests under way are aborted and files not uploaded yet fail with
	 * an error named "AbortError". The files already uploaded stay in the folder, and the
	 * upload rejects with a FolderUploadError (with a PinataError named "AbortError" once
	 * every file is uploaded and the folder is being finished).
	 */
	signal?: AbortSignal;
	/**
	 * Called when the server refuses the JWT (401 or 403) during the upload, the final
	 * folder sync included: returns a new one, which the SDK then uses as with setNewJwt,
	 * and the refused requests are sent again, without counting against `retries`. Called
	 * once per refused JWT, however many files it failed. A file may be refused a renewed
	 * JWT twice in a row without progress before it fails; any byte the server accepts
	 * starts that count over, so a file can outlive many JWTs. Without it, or when it
	 * returns nothing, the refused files fail, and so do the files not sent yet until
	 * another JWT is set. A cancel (`signal`) doesn't wait for it to settle. Not used with
	 * `keys`.
	 */
	refreshJwt?: () => Promise<string | undefined> | string | undefined;
};

/** A file of an uploaded folder */
export type FolderFileResult = {
	/** The file's position in the files given */
	index: number;
	path: string;
	size: number;
	/** The file's own CID; empty when the server did not return it (see FolderUploadEvent) */
	cid: string;
};

/** The uploaded folder (its CID covers every file) and its files */
export type FolderUploadResponse = UploadResponse & {
	files: FolderFileResult[];
	/**
	 * The same content was already uploaded: the server kept that folder and removed this
	 * one. `id`, `name`, `cid` and the files' paths are that folder's; `group_id` and
	 * `keyvalues` are the ones requested, which it may not have.
	 */
	is_duplicate?: boolean;
};

export type SignedUploadUrlOptions = {
	date?: number;
	expires: number;
	groupId?: string;
	name?: string;
	keyvalues?: Record<string, string>;
	vectorize?: boolean;
	maxFileSize?: number;
	/**
	 * Restrict the signed URL to specific MIME types.
	 *
	 * NOTE: For directory uploads (e.g. `pinata.upload.public.fileArray(...).url(...)`),
	 * this array MUST include the synthetic `"directory"` MIME type — otherwise the
	 * upload will be rejected with `400 "Presigned URL does not grant permissions to
	 * upload detected MIME type: directory"`. Aliases like `application/x-directory` or
	 * `inode/directory` are NOT accepted, and a wildcard (`["*"]` / `["*\/*"]`) does not
	 * cover it.
	 *
	 * Example: `mimeTypes: ["directory"]` (or `["directory", "text/plain"]` to also
	 * allow plain-text files inside the directory).
	 */
	mimeTypes?: string[];
	/**
	 * Mint this signed URL for directory uploads (e.g. `fileArray(...).url(...)`).
	 *
	 * Adds `"directory"` to `mimeTypes` so the API permits the synthetic directory
	 * MIME type. Any other entries in `mimeTypes` are preserved, so you can both
	 * allow a directory and constrain the file types inside it.
	 */
	forDirectory?: boolean;
	streamable?: boolean;
	car?: boolean;
	/**
	 * CID version "v1" or "v0" (defaults to v1 if falsy)
	 */
	cid_version?: CidVersion;
};

export type UploadCIDOptions = {
	metadata?: PinataMetadata;
	peerAddresses?: string[];
	keys?: string;
	groupId?: string;
};

export type PinByCIDResponse = {
	id: string;
	cid: string;
	date_queued: string;
	name: string;
	status: string;
	keyvalues: Record<string, any> | null;
	host_nodes: string[] | null;
	group_id: string | null;
};

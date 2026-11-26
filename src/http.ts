/**
 * Sends a JSON response with proper Content-Type headers.
 */
export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
    },
  });
}

/**
 * Standardized error payload so clients always receive structured JSON errors.
 */
export function errorResponse(
  status: number,
  message: string,
  details?: Record<string, unknown>,
): Response {
  return jsonResponse(
    {
      error: message,
      ...(details ? { details } : {}),
    },
    status,
  );
}

/**
 * Safely parses a JSON request body.
 * Returns `{ ok: true, data }` or `{ ok: false, response }` with HTTP 400
 * so malformed JSON never leaks as an unhandled 500 error.
 */
export async function parseJsonBody(
  request: Request,
): Promise<
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: Response }
> {
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    return {
      ok: false,
      response: errorResponse(400, "Invalid JSON request body."),
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      response: errorResponse(400, "Request body must be a JSON object."),
    };
  }

  return { ok: true, data: parsed as Record<string, unknown> };
}

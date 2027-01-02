export interface ServerRequest {
  method?: string
  headers: Record<string, string>
  body?: Uint8Array | string
  redirect?: RequestRedirect
}

export interface ServerAnswer {
  status: number
  headers: Record<string, string>
  body: Uint8Array
}

const NO_BODY = new Set([101, 103, 204, 205, 304])

export const answerOf = ({ status, headers, body }: ServerAnswer): Response => new Response(NO_BODY.has(status) ? null : (body as BlobPart), { status, headers })

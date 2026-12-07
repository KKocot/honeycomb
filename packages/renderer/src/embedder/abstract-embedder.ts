const SAFE_EMBED_PATTERN = /^([\w/?=.-]+) ([a-z0-9]+) ~~~/;
const EMBED_TOKEN_BYTES = 12;
const EMBED_TOKEN_PATTERN = /^[0-9a-f]{24}$/;

export interface EmbedTextNode {
  data: string;
}

/** Per-document random token for embed markers; undefined when no CSPRNG is available. */
export function generate_embed_token(): string | undefined {
  const crypto_api = (globalThis as { crypto?: Partial<Crypto> }).crypto;
  if (!crypto_api || typeof crypto_api.getRandomValues !== "function") {
    return undefined;
  }
  try {
    const bytes = new Uint8Array(EMBED_TOKEN_BYTES);
    crypto_api.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join(
      "",
    );
  } catch {
    return undefined;
  }
}

function is_valid_token(token: string | undefined): token is string {
  return typeof token === "string" && EMBED_TOKEN_PATTERN.test(token);
}

function marker_prefix(token: string): string {
  return `~~~ embed-${token}:`;
}

function update_inside_tag(fragment: string, inside_tag: boolean): boolean {
  const last_open = fragment.lastIndexOf("<");
  const last_close = fragment.lastIndexOf(">");
  if (last_open === -1 && last_close === -1) return inside_tag;
  return last_open > last_close;
}

function strip_orphaned_token(output: string, token: string): string {
  const orphan = new RegExp(`(?:~~~ )?embed-${token}:?|${token}`, "g");
  return output.replace(orphan, "");
}

export abstract class AbstractEmbedder {
  public abstract type: string;

  public abstract get_embed_metadata(
    text_node: EmbedTextNode,
  ): EmbedMetadata | undefined;

  public abstract process_embed(
    id: string,
    size: { width: number; height: number },
  ): string;

  public static get_embed_marker(
    id: string,
    type: string,
    token: string,
  ): string {
    return `${marker_prefix(token)}${id} ${type} ~~~`;
  }

  public static insert_all_embeds(
    embedders: AbstractEmbedder[],
    input: string,
    size: { width: number; height: number },
    token: string | undefined,
  ): string {
    if (!is_valid_token(token)) return input;

    const parts = input.split(marker_prefix(token));
    const sections: string[] = [parts[0]];
    let inside_tag = update_inside_tag(parts[0], false);

    for (let index = 1; index < parts.length; index++) {
      const part = parts[index];
      const ends_inside_tag = inside_tag;
      inside_tag = update_inside_tag(part, inside_tag);

      if (ends_inside_tag) {
        sections.push(part);
        continue;
      }

      const match = part.match(SAFE_EMBED_PATTERN);
      const embedder = match
        ? embedders.find((candidate) => candidate.type === match[2])
        : undefined;
      if (!match || !embedder) {
        sections.push(part);
        continue;
      }

      sections.push(embedder.process_embed(match[1], size));
      sections.push(part.substring(match[0].length));
    }

    return strip_orphaned_token(sections.join(""), token);
  }
}

export interface EmbedMetadata {
  id: string;
  url: string;
  image?: string;
  link?: string;
}

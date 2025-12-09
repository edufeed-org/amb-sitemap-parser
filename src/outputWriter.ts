import { promises as fs } from 'fs';
import { dirname } from 'path';
import type { ExtractedMetadata } from './types.js';

/**
 * Result of writing JSONL output
 */
export interface WriteResult {
  recordsWritten: number;
  filepath: string;
}

/**
 * Validates that the output path is valid and writable
 * 
 * @param filepath - Path to validate
 * @throws Error if path is invalid or directory doesn't exist
 */
export async function validateOutputPath(filepath: string): Promise<void> {
  if (!filepath || filepath.trim() === '') {
    throw new Error('Output filepath cannot be empty');
  }

  // Check if parent directory exists
  const dir = dirname(filepath);
  try {
    await fs.access(dir);
  } catch (error) {
    throw new Error(`Output directory does not exist: ${dir}`);
  }
}

/**
 * Writes extracted metadata to a JSON Lines (JSONL) file
 * 
 * Flattens the metadata array so that each JSON-LD object becomes a separate line.
 * Each line contains:
 * - url: The source URL of the page
 * - jsonLd: A single JSON-LD object from that page
 * 
 * This format is ideal for streaming and piping to other tools.
 * 
 * @param metadata - Array of extracted metadata
 * @param filepath - Path to write the JSONL file
 * @returns Result containing count of records written
 * 
 * @example
 * ```typescript
 * const result = await writeJsonLines(metadata, 'output.jsonl');
 * console.log(`Wrote ${result.recordsWritten} records`);
 * ```
 */
export async function writeJsonLines(
  metadata: ExtractedMetadata[],
  filepath: string
): Promise<WriteResult> {
  // Validate path before processing
  await validateOutputPath(filepath);

  const lines: string[] = [];

  // Flatten: one line per JSON-LD object
  for (const item of metadata) {
    if (!item.jsonLd || item.jsonLd.length === 0) {
      continue; // Skip items without JSON-LD data
    }

    for (const jsonLdObject of item.jsonLd) {
      const record = {
        url: item.url,
        jsonLd: jsonLdObject,
      };
      lines.push(JSON.stringify(record));
    }
  }

  // Write all lines with newline separator
  const content = lines.length > 0 ? lines.join('\n') + '\n' : '';
  await fs.writeFile(filepath, content, 'utf-8');

  return {
    recordsWritten: lines.length,
    filepath,
  };
}

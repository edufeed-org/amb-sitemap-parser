import * as cheerio from 'cheerio';
import type { FetchResult, ExtractedMetadata, LoggerFunction } from './types.js';

export interface MetadataExtractorOptions {
  logger?: LoggerFunction;
  validateSchema?: boolean;
}

/**
 * Extracts metadata (especially JSON-LD) from HTML pages
 * 
 * @example
 * ```typescript
 * const extractor = new MetadataExtractor();
 * const metadata = await extractor.extractFromPage(fetchResult);
 * ```
 */
export class MetadataExtractor {
  private logger?: LoggerFunction;
  private validateSchema: boolean;

  constructor(options: MetadataExtractorOptions = {}) {
    this.logger = options.logger;
    this.validateSchema = options.validateSchema ?? false;
  }

  /**
   * Extract metadata from multiple fetch results
   * 
   * @param results - Array of fetch results
   * @returns Array of extracted metadata
   */
  async extractFromPages(results: FetchResult[]): Promise<ExtractedMetadata[]> {
    const extractions: ExtractedMetadata[] = [];
    this.logger?.(`Starting metadata extraction from ${results.length} pages...`, 'info');

    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (!result) continue; // Skip if somehow undefined

      this.logger?.(`Processing page ${i + 1}/${results.length}: ${result.url}`, 'info');

      try {
        const extraction = await this.extractFromPage(result);
        extractions.push(extraction);

        if (extraction.jsonLd && extraction.jsonLd.length > 0) {
          this.logger?.(`Found ${extraction.jsonLd.length} JSON-LD objects in ${result.url}`, 'info');
        } else {
          this.logger?.(`No JSON-LD data found in ${result.url}`, 'warn');
        }
      } catch (error) {
        this.logger?.(`Failed to extract metadata from ${result.url}: ${error}`, 'error');
        extractions.push({
          url: result.url,
          extractionTime: 0,
          error: error instanceof Error ? error.message : 'Unknown extraction error',
        });
      }
    }

    const successfulExtractions = extractions.filter(e => !e.error && (e.jsonLd || e.name || e.description));
    this.logger?.(`Metadata extraction complete: ${successfulExtractions.length}/${extractions.length} pages had extractable content`, 'info');

    return extractions;
  }

  /**
   * Extract metadata from a single page result
   * 
   * @param result - Fetch result containing HTML
   * @returns Extracted metadata including JSON-LD, name, and description
   */
  async extractFromPage(result: FetchResult): Promise<ExtractedMetadata> {
    const startTime = Date.now();

    try {
      if (!result.success || !result.html) {
        return {
          url: result.url,
          extractionTime: Date.now() - startTime,
          error: result.error || 'No HTML content available',
        };
      }

      const $ = cheerio.load(result.html);

      // Extract JSON-LD data
      const jsonLdData = this.extractJsonLdData($);

      // Extract basic metadata
      const title = this.extractTitle($);
      const description = this.extractDescription($);

      const metadata: ExtractedMetadata = {
        url: result.url,
        extractionTime: Date.now() - startTime,
      };

      if (jsonLdData.length > 0) {
        metadata.jsonLd = jsonLdData;
      }

      if (title) {
        metadata.name = title;
      }

      if (description) {
        metadata.description = description;
      }

      return metadata;

    } catch (error) {
      return {
        url: result.url,
        extractionTime: Date.now() - startTime,
        error: error instanceof Error ? error.message : 'Unknown extraction error',
      };
    }
  }

  /**
   * Extract JSON-LD script tags from HTML
   */
  private extractJsonLdData($: cheerio.CheerioAPI): any[] {
    const jsonLdScripts: any[] = [];

    $('script[type="application/ld+json"]').each((_: number, element: any) => {
      try {
        // Use cheerio's text() method which automatically decodes HTML entities
        const scriptContent = $(element).text().trim();

        if (scriptContent) {
          const parsed = JSON.parse(scriptContent);
          jsonLdScripts.push(parsed);
        }
      } catch (error) {
        // Skip malformed JSON-LD
        this.logger?.(
          `Skipping malformed JSON-LD in ${$(element).closest('html').find('title').text() || 'unknown page'}: ${error}`,
          'warn'
        );
      }
    });

    return jsonLdScripts;
  }

  /**
   * Extract page title
   */
  private extractTitle($: cheerio.CheerioAPI): string | undefined {
    // Try different title sources in order of preference
    const titleSelectors = [
      'title',
      'meta[property="og:title"]',
      'meta[name="twitter:title"]',
      'h1',
    ];

    for (const selector of titleSelectors) {
      if (selector === 'title') {
        const title = $('title').text().trim();
        if (title) return title;
      } else if (selector.startsWith('meta[')) {
        const content = $(selector).attr('content')?.trim();
        if (content) return content;
      } else {
        const text = $(selector).first().text().trim();
        if (text) return text;
      }
    }

    return undefined;
  }

  /**
   * Extract page description
   */
  private extractDescription($: cheerio.CheerioAPI): string | undefined {
    // Try different description sources in order of preference
    const descSelectors = [
      'meta[name="description"]',
      'meta[property="og:description"]',
      'meta[name="twitter:description"]',
    ];

    for (const selector of descSelectors) {
      const content = $(selector).attr('content')?.trim();
      if (content) return content;
    }

    return undefined;
  }

  /**
   * Filter metadata to only include AMB-relevant data
   * This looks for LearningResource, Course, or educational schema.org types
   * 
   * @param metadata - Array of extracted metadata
   * @returns Filtered array containing only educational content
   */
  static filterEducationalMetadata(metadata: ExtractedMetadata[]): ExtractedMetadata[] {
    return metadata.filter(item => {
      if (!item.jsonLd) return false;

      return item.jsonLd.some((data: any) => {
        const type = data['@type'] || data.type;
        if (!type) return false;

        const types = Array.isArray(type) ? type : [type];

        return types.some((t: string) =>
          t.includes('LearningResource') ||
          t.includes('Course') ||
          t.includes('Educational') ||
          t.includes('CreativeWork') ||
          t.includes('Article')
        );
      });
    });
  }

  /**
   * Validate that extracted data has meaningful content
   * 
   * @param metadata - Extracted metadata to validate
   * @returns True if the metadata has valid content
   */
  static hasValidContent(metadata: ExtractedMetadata): boolean {
    return !!(
      metadata.jsonLd ||
      metadata.name ||
      metadata.description
    );
  }
}

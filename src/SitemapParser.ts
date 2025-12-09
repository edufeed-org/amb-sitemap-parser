import { XMLParser } from 'fast-xml-parser';
import type { SitemapUrl, ParsedSitemap, LoggerFunction } from './types.js';

export interface SitemapParserOptions {
  logger?: LoggerFunction;
}

/**
 * Parser for XML sitemap files
 * 
 * @example
 * ```typescript
 * const parser = new SitemapParser();
 * const sitemap = await parser.parseSitemap(xmlContent);
 * console.log(sitemap.urls);
 * ```
 */
export class SitemapParser {
  private xmlParser: XMLParser;
  private logger?: LoggerFunction;

  constructor(options: SitemapParserOptions = {}) {
    this.logger = options.logger;
    this.xmlParser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      allowBooleanAttributes: true,
    });
  }

  /**
   * Parse a sitemap XML string and extract URLs
   * 
   * @param xmlContent - The XML content to parse
   * @returns Parsed sitemap with URLs and index flag
   * @throws Error if XML is malformed or invalid
   */
  async parseSitemap(xmlContent: string): Promise<ParsedSitemap> {
    try {
      // Trim leading whitespace to handle malformed sitemaps with empty lines before XML declaration
      const trimmedContent = xmlContent.trimStart();
      const parsed = this.xmlParser.parse(trimmedContent);

      // Check if this is a sitemap index
      if (parsed.sitemapindex) {
        return {
          urls: this.extractUrlsFromIndex(parsed.sitemapindex),
          isIndex: true,
        };
      }

      // Regular sitemap
      if (parsed.urlset) {
        return {
          urls: this.extractUrlsFromUrlset(parsed.urlset),
          isIndex: false,
        };
      }

      throw new Error('Invalid sitemap format: missing urlset or sitemapindex');

    } catch (error) {
      throw new Error(`Failed to parse sitemap XML: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Parse a sitemap directly from a URL
   * 
   * @param url - The URL of the sitemap to fetch and parse
   * @returns Parsed sitemap with URLs and index flag
   * @throws Error if fetch fails or XML is invalid
   */
  async parseFromUrl(url: string): Promise<ParsedSitemap> {
    this.logger?.(`Fetching sitemap from ${url}`, 'info');
    
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'amb-sitemap-parser/0.1.0',
        'Accept': 'application/xml, text/xml, */*',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch sitemap: HTTP ${response.status}`);
    }

    const xml = await response.text();
    return this.parseSitemap(xml);
  }

  /**
   * Extract URLs from a sitemap index
   */
  private extractUrlsFromIndex(sitemapindex: any): SitemapUrl[] {
    const sitemaps = Array.isArray(sitemapindex.sitemap)
      ? sitemapindex.sitemap
      : [sitemapindex.sitemap];

    return sitemaps
      .filter((sitemap: any) => sitemap && sitemap.loc)
      .map((sitemap: any) => ({
        loc: sitemap.loc,
        lastmod: sitemap.lastmod,
      }));
  }

  /**
   * Extract URLs from a regular sitemap urlset
   */
  private extractUrlsFromUrlset(urlset: any): SitemapUrl[] {
    if (!urlset.url) {
      return [];
    }

    const urls = Array.isArray(urlset.url) ? urlset.url : [urlset.url];

    return urls
      .filter((url: any) => url && url.loc)
      .map((url: any) => ({
        loc: url.loc,
        lastmod: url.lastmod,
        changefreq: url.changefreq,
        priority: url.priority,
      }));
  }

  /**
   * Validate if a URL looks like a valid sitemap URL
   * 
   * @param url - The URL to validate
   * @returns True if the URL is valid
   */
  static isValidSitemapUrl(url: string): boolean {
    try {
      const urlObj = new URL(url);
      return urlObj.protocol === 'http:' || urlObj.protocol === 'https:';
    } catch {
      return false;
    }
  }

  /**
   * Filter URLs to only include likely educational resource URLs
   * This is a basic heuristic - can be enhanced based on specific requirements
   * 
   * @param urls - Array of sitemap URLs to filter
   * @returns Filtered array of URLs
   */
  static filterEducationalUrls(urls: SitemapUrl[]): SitemapUrl[] {
    return urls.filter(url => {
      const urlPath = url.loc.toLowerCase();
      // Basic filtering for common educational content patterns
      return (
        urlPath.includes('/course') ||
        urlPath.includes('/lesson') ||
        urlPath.includes('/module') ||
        urlPath.includes('/resource') ||
        urlPath.includes('/material') ||
        urlPath.includes('/content') ||
        urlPath.includes('/oer') ||
        urlPath.includes('/learning')
      );
    });
  }
}

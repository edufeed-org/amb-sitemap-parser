/**
 * Represents a URL entry in a sitemap
 */
export interface SitemapUrl {
  loc: string;
  lastmod?: string;
  changefreq?: string;
  priority?: string;
}

/**
 * Result of parsing a sitemap
 */
export interface ParsedSitemap {
  urls: SitemapUrl[];
  isIndex: boolean;
}

/**
 * Result of fetching a single page
 */
export interface FetchResult {
  url: string;
  success: boolean;
  html?: string;
  error?: string;
  statusCode?: number;
  responseTime?: number;
}

/**
 * Options for configuring the page fetcher
 */
export interface FetchOptions {
  timeout?: number;
  maxConcurrency?: number;
  userAgent?: string;
  delayBetweenRequests?: number;
}

/**
 * Metadata extracted from a web page
 */
export interface ExtractedMetadata {
  url: string;
  jsonLd?: any[];
  name?: string;
  description?: string;
  extractionTime: number;
  error?: string;
}

/**
 * Logger function type for optional logging
 */
export type LoggerFunction = (message: string, level: 'info' | 'warn' | 'error') => void;

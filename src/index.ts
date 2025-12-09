/**
 * amb-sitemap-parser
 * 
 * A library for parsing sitemaps and extracting educational metadata from web pages
 * 
 * @packageDocumentation
 */

// Export all classes
export { SitemapParser } from './SitemapParser.js';
export type { SitemapParserOptions } from './SitemapParser.js';

export { PageFetcher } from './PageFetcher.js';
export type { PageFetcherOptions } from './PageFetcher.js';

export { MetadataExtractor } from './MetadataExtractor.js';
export type { MetadataExtractorOptions } from './MetadataExtractor.js';

// Export all types
export type {
  SitemapUrl,
  ParsedSitemap,
  FetchResult,
  FetchOptions,
  ExtractedMetadata,
  LoggerFunction,
} from './types.js';

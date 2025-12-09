#!/usr/bin/env node

import { Command } from 'commander';
import { SitemapParser } from './SitemapParser.js';
import { PageFetcher } from './PageFetcher.js';
import { MetadataExtractor } from './MetadataExtractor.js';
import { writeJsonLines, validateOutputPath } from './outputWriter.js';

const program = new Command();

program
  .name('amb-sitemap-parser')
  .description('Parse sitemaps and extract educational metadata from web pages')
  .version('0.1.0');

// Parse command
program
  .command('parse')
  .description('Parse a sitemap and list all URLs')
  .argument('<sitemap-url>', 'URL of the sitemap to parse')
  .option('-l, --limit <number>', 'Limit to first N URLs', parseInt)
  .option('-p, --pretty', 'Pretty-print JSON output', false)
  .action(async (sitemapUrl: string, options: { limit?: number; pretty: boolean }) => {
    try {
      const parser = new SitemapParser();
      const sitemap = await parser.parseFromUrl(sitemapUrl);

      let urls = sitemap.urls.map(u => u.loc);
      
      if (options.limit) {
        urls = urls.slice(0, options.limit);
      }

      const output = {
        urls,
        isIndex: sitemap.isIndex,
        count: urls.length,
      };

      const json = options.pretty 
        ? JSON.stringify(output, null, 2)
        : JSON.stringify(output);
      
      console.log(json);
      process.exit(0);
    } catch (error) {
      console.error('Error:', error instanceof Error ? error.message : 'Unknown error');
      process.exit(1);
    }
  });

// Extract command
program
  .command('extract')
  .description('Full pipeline: parse sitemap, fetch pages, extract educational metadata')
  .argument('<sitemap-url>', 'URL of the sitemap to parse')
  .option('-l, --limit <number>', 'Limit URLs to process', parseInt)
  .option('-c, --max-concurrency <number>', 'Maximum concurrent requests', parseInt, 5)
  .option('-t, --timeout <number>', 'Request timeout in milliseconds', parseInt, 30000)
  .option('-o, --output <filepath>', 'Save metadata to JSONL file (one JSON-LD object per line)')
  .option('-p, --pretty', 'Pretty-print JSON output', false)
  .option('--jsonl', 'Output resources as newline-delimited JSON to stdout (one resource per line)', false)
  .option('-v, --verbose', 'Show progress logs', false)
  .action(async (sitemapUrl: string, options: {
    limit?: number;
    maxConcurrency: number;
    timeout: number;
    output?: string;
    pretty: boolean;
    jsonl: boolean;
    verbose: boolean;
  }) => {
    try {
      // Validate mutually exclusive options
      if (options.output && options.jsonl) {
        console.error('Error: Cannot use --output and --jsonl together.');
        console.error('Use --output file.jsonl for file output, or --jsonl for stdout streaming.');
        process.exit(1);
      }

      // Logger function that writes to stderr if verbose is enabled
      const logger = options.verbose
        ? (message: string, level: 'info' | 'warn' | 'error') => {
            const prefix = level === 'error' ? '[ERROR]' : level === 'warn' ? '[WARN]' : '[INFO]';
            console.error(`${prefix} ${message}`);
          }
        : undefined;

      // Step 1: Parse sitemap
      if (options.verbose) {
        console.error(`[INFO] Parsing sitemap: ${sitemapUrl}`);
      }
      const parser = new SitemapParser({ logger });
      const sitemap = await parser.parseFromUrl(sitemapUrl);

      let urls = sitemap.urls;
      if (options.limit) {
        urls = urls.slice(0, options.limit);
      }

      const totalUrls = urls.length;
      if (options.verbose) {
        console.error(`[INFO] Found ${totalUrls} URLs to process`);
      }

      // Step 2: Fetch pages
      if (options.verbose) {
        console.error(`[INFO] Fetching pages with concurrency: ${options.maxConcurrency}`);
      }
      const fetcher = new PageFetcher({
        logger,
        maxConcurrency: options.maxConcurrency,
        timeout: options.timeout,
      });
      const fetchResults = await fetcher.fetchPages(urls);

      const fetchedCount = fetchResults.filter(r => r.success).length;
      if (options.verbose) {
        console.error(`[INFO] Successfully fetched ${fetchedCount}/${totalUrls} pages`);
      }

      // Step 3: Extract metadata
      if (options.verbose) {
        console.error(`[INFO] Extracting metadata from fetched pages`);
      }
      const extractor = new MetadataExtractor({ logger });
      const metadata = await extractor.extractFromPages(fetchResults);

      const withMetadataCount = metadata.filter(m => !m.error && (m.jsonLd || m.name || m.description)).length;
      if (options.verbose) {
        console.error(`[INFO] Extracted metadata from ${withMetadataCount}/${fetchedCount} pages`);
      }

      // Step 4: Filter educational content
      if (options.verbose) {
        console.error(`[INFO] Filtering for educational content`);
      }
      const educationalMetadata = MetadataExtractor.filterEducationalMetadata(metadata);

      if (options.verbose) {
        console.error(`[INFO] Found ${educationalMetadata.length} pages with educational metadata`);
      }

      // Step 5: Handle output
      if (options.jsonl) {
        // Output JSONL to stdout - one AMB resource per line
        for (const item of educationalMetadata) {
          if (item.jsonLd && Array.isArray(item.jsonLd)) {
            for (const resource of item.jsonLd) {
              console.log(JSON.stringify(resource));
            }
          }
        }
        process.exit(0);
      } else if (options.output) {
        // Validate output path early
        try {
          await validateOutputPath(options.output);
        } catch (error) {
          console.error('Error:', error instanceof Error ? error.message : 'Invalid output path');
          process.exit(1);
        }

        // Write JSONL file
        if (options.verbose) {
          console.error(`[INFO] Writing output to ${options.output}`);
        }

        try {
          const writeResult = await writeJsonLines(educationalMetadata, options.output);
          
          if (options.verbose) {
            console.error(`[INFO] Wrote ${writeResult.recordsWritten} records to ${options.output}`);
          }

          // Output summary only (not full metadata)
          const summary = {
            summary: {
              totalUrls,
              fetched: fetchedCount,
              withMetadata: withMetadataCount,
              educational: educationalMetadata.length,
              recordsWritten: writeResult.recordsWritten,
            },
          };

          const json = options.pretty
            ? JSON.stringify(summary, null, 2)
            : JSON.stringify(summary);

          console.log(json);
          process.exit(0);
        } catch (error) {
          console.error('Error writing output file:', error instanceof Error ? error.message : 'Unknown error');
          process.exit(1);
        }
      } else {
        // No output file: existing behavior (full metadata + summary to stdout)
        const output = {
          metadata: educationalMetadata,
          summary: {
            totalUrls,
            fetched: fetchedCount,
            withMetadata: withMetadataCount,
            educational: educationalMetadata.length,
          },
        };

        const json = options.pretty
          ? JSON.stringify(output, null, 2)
          : JSON.stringify(output);

        console.log(json);
        process.exit(0);
      }
    } catch (error) {
      console.error('Error:', error instanceof Error ? error.message : 'Unknown error');
      process.exit(1);
    }
  });

// Fetch command
program
  .command('fetch')
  .description('Fetch URL(s) directly and extract educational metadata (no sitemap needed)')
  .argument('<urls...>', 'One or more URLs to fetch and extract metadata from')
  .option('-c, --max-concurrency <number>', 'Maximum concurrent requests', parseInt, 5)
  .option('-t, --timeout <number>', 'Request timeout in milliseconds', parseInt, 30000)
  .option('-o, --output <filepath>', 'Save metadata to JSONL file (one JSON-LD object per line)')
  .option('-p, --pretty', 'Pretty-print JSON output', false)
  .option('--jsonl', 'Output resources as newline-delimited JSON to stdout (one resource per line)', false)
  .option('-v, --verbose', 'Show progress logs', false)
  .action(async (urls: string[], options: {
    maxConcurrency: number;
    timeout: number;
    output?: string;
    pretty: boolean;
    jsonl: boolean;
    verbose: boolean;
  }) => {
    try {
      // Validate mutually exclusive options
      if (options.output && options.jsonl) {
        console.error('Error: Cannot use --output and --jsonl together.');
        console.error('Use --output file.jsonl for file output, or --jsonl for stdout streaming.');
        process.exit(1);
      }

      // Logger function that writes to stderr if verbose is enabled
      const logger = options.verbose
        ? (message: string, level: 'info' | 'warn' | 'error') => {
            const prefix = level === 'error' ? '[ERROR]' : level === 'warn' ? '[WARN]' : '[INFO]';
            console.error(`${prefix} ${message}`);
          }
        : undefined;

      // Validate URLs
      const invalidUrls = urls.filter(url => !PageFetcher.isValidUrl(url));
      if (invalidUrls.length > 0) {
        console.error('Error: Invalid URLs provided:');
        invalidUrls.forEach(url => console.error(`  - ${url}`));
        process.exit(1);
      }

      // Convert URLs to SitemapUrl format
      const sitemapUrls = urls.map(url => ({ loc: url }));
      const totalUrls = sitemapUrls.length;

      if (options.verbose) {
        console.error(`[INFO] Processing ${totalUrls} URL(s)`);
      }

      // Step 1: Fetch pages
      if (options.verbose) {
        console.error(`[INFO] Fetching pages with concurrency: ${options.maxConcurrency}`);
      }
      const fetcher = new PageFetcher({
        logger,
        maxConcurrency: options.maxConcurrency,
        timeout: options.timeout,
      });
      const fetchResults = await fetcher.fetchPages(sitemapUrls);

      const fetchedCount = fetchResults.filter(r => r.success).length;
      if (options.verbose) {
        console.error(`[INFO] Successfully fetched ${fetchedCount}/${totalUrls} pages`);
      }

      // Step 2: Extract metadata
      if (options.verbose) {
        console.error(`[INFO] Extracting metadata from fetched pages`);
      }
      const extractor = new MetadataExtractor({ logger });
      const metadata = await extractor.extractFromPages(fetchResults);

      const withMetadataCount = metadata.filter(m => !m.error && (m.jsonLd || m.name || m.description)).length;
      if (options.verbose) {
        console.error(`[INFO] Extracted metadata from ${withMetadataCount}/${fetchedCount} pages`);
      }

      // Step 3: Filter educational content
      if (options.verbose) {
        console.error(`[INFO] Filtering for educational content`);
      }
      const educationalMetadata = MetadataExtractor.filterEducationalMetadata(metadata);

      if (options.verbose) {
        console.error(`[INFO] Found ${educationalMetadata.length} pages with educational metadata`);
      }

      // Step 4: Handle output
      if (options.jsonl) {
        // Output JSONL to stdout - one AMB resource per line
        for (const item of educationalMetadata) {
          if (item.jsonLd && Array.isArray(item.jsonLd)) {
            for (const resource of item.jsonLd) {
              console.log(JSON.stringify(resource));
            }
          }
        }
        process.exit(0);
      } else if (options.output) {
        // Validate output path early
        try {
          await validateOutputPath(options.output);
        } catch (error) {
          console.error('Error:', error instanceof Error ? error.message : 'Invalid output path');
          process.exit(1);
        }

        // Write JSONL file
        if (options.verbose) {
          console.error(`[INFO] Writing output to ${options.output}`);
        }

        try {
          const writeResult = await writeJsonLines(educationalMetadata, options.output);
          
          if (options.verbose) {
            console.error(`[INFO] Wrote ${writeResult.recordsWritten} records to ${options.output}`);
          }

          // Output summary only (not full metadata)
          const summary = {
            summary: {
              totalUrls,
              fetched: fetchedCount,
              withMetadata: withMetadataCount,
              educational: educationalMetadata.length,
              recordsWritten: writeResult.recordsWritten,
            },
          };

          const json = options.pretty
            ? JSON.stringify(summary, null, 2)
            : JSON.stringify(summary);

          console.log(json);
          process.exit(0);
        } catch (error) {
          console.error('Error writing output file:', error instanceof Error ? error.message : 'Unknown error');
          process.exit(1);
        }
      } else {
        // No output file: existing behavior (full metadata + summary to stdout)
        const output = {
          metadata: educationalMetadata,
          summary: {
            totalUrls,
            fetched: fetchedCount,
            withMetadata: withMetadataCount,
            educational: educationalMetadata.length,
          },
        };

        const json = options.pretty
          ? JSON.stringify(output, null, 2)
          : JSON.stringify(output);

        console.log(json);
        process.exit(0);
      }
    } catch (error) {
      console.error('Error:', error instanceof Error ? error.message : 'Unknown error');
      process.exit(1);
    }
  });

program.parse();

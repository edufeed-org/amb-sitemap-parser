import type { SitemapUrl, FetchResult, FetchOptions, LoggerFunction } from './types.js';

export interface PageFetcherOptions extends FetchOptions {
  logger?: LoggerFunction;
  retryAttempts?: number;
  retryDelay?: number;
}

/**
 * Fetches web pages with concurrency control and rate limiting
 * 
 * @example
 * ```typescript
 * const fetcher = new PageFetcher({ maxConcurrency: 5 });
 * const results = await fetcher.fetchPages(urls);
 * ```
 */
export class PageFetcher {
  private defaultOptions: Required<Omit<PageFetcherOptions, 'logger' | 'retryAttempts' | 'retryDelay'>>;
  private logger?: LoggerFunction;
  private retryAttempts: number;
  private retryDelay: number;

  constructor(options: PageFetcherOptions = {}) {
    this.logger = options.logger;
    this.retryAttempts = options.retryAttempts ?? 0;
    this.retryDelay = options.retryDelay ?? 1000;
    this.defaultOptions = {
      timeout: options.timeout ?? 30000,
      maxConcurrency: options.maxConcurrency ?? 5,
      userAgent: options.userAgent ?? 'amb-sitemap-parser/0.1.0 (Educational Research)',
      delayBetweenRequests: options.delayBetweenRequests ?? 100,
    };
  }

  /**
   * Fetch multiple pages concurrently with rate limiting
   * 
   * @param urls - Array of sitemap URLs to fetch
   * @param options - Override default fetch options
   * @returns Array of fetch results
   */
  async fetchPages(urls: SitemapUrl[], options: Partial<FetchOptions> = {}): Promise<FetchResult[]> {
    const opts = { ...this.defaultOptions, ...options };
    const results: FetchResult[] = [];
    const totalBatches = Math.ceil(urls.length / opts.maxConcurrency);

    this.logger?.(`Starting to fetch ${urls.length} pages in ${totalBatches} batches (max ${opts.maxConcurrency} concurrent)`, 'info');

    // Process URLs in batches to control concurrency
    for (let i = 0; i < urls.length; i += opts.maxConcurrency) {
      const batchIndex = Math.floor(i / opts.maxConcurrency) + 1;
      const batch = urls.slice(i, i + opts.maxConcurrency);
      this.logger?.(`Processing batch ${batchIndex}/${totalBatches} (${batch.length} URLs)`, 'info');

      const batchPromises = batch.map(url => this.fetchSinglePage(url.loc, opts));

      try {
        const batchResults = await Promise.all(batchPromises);
        results.push(...batchResults);

        const successfulInBatch = batchResults.filter(r => r.success).length;
        this.logger?.(`Batch ${batchIndex} complete: ${successfulInBatch}/${batch.length} successful`, 'info');
      } catch (error) {
        this.logger?.(`Batch ${batchIndex} failed: ${error}`, 'error');
        // Add failed results for all URLs in this batch
        const failedResults = batch.map(url => ({
          url: url.loc,
          success: false,
          error: 'Batch processing failed',
        }));
        results.push(...failedResults);
      }

      // Add delay between batches if not the last batch
      if (i + opts.maxConcurrency < urls.length) {
        await this.delay(opts.delayBetweenRequests * opts.maxConcurrency);
      }
    }

    const totalSuccessful = results.filter(r => r.success).length;
    this.logger?.(`Page fetching complete: ${totalSuccessful}/${results.length} pages fetched successfully`, 'info');
    return results;
  }

  /**
   * Fetch a single page with timeout and error handling
   * 
   * @param url - The URL to fetch
   * @param options - Fetch options
   * @returns Fetch result with HTML content or error
   */
  async fetchSinglePage(url: string, options?: Required<Omit<FetchOptions, 'maxConcurrency' | 'delayBetweenRequests'>>): Promise<FetchResult> {
    const opts = options ?? {
      timeout: this.defaultOptions.timeout,
      userAgent: this.defaultOptions.userAgent,
    };

    const startTime = Date.now();

    for (let attempt = 0; attempt <= this.retryAttempts; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), opts.timeout);

        const response = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': opts.userAgent,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.5',
            'Accept-Encoding': 'gzip, deflate',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1',
          },
          redirect: 'follow',
        });

        clearTimeout(timeoutId);

        const responseTime = Date.now() - startTime;

        if (!response.ok) {
          if (attempt < this.retryAttempts) {
            this.logger?.(`Retry attempt ${attempt + 1}/${this.retryAttempts} for ${url}`, 'warn');
            await this.delay(this.retryDelay * (attempt + 1));
            continue;
          }

          return {
            url,
            success: false,
            error: `HTTP ${response.status}: ${response.statusText}`,
            statusCode: response.status,
            responseTime,
          };
        }

        const html = await response.text();

        return {
          url,
          success: true,
          html,
          statusCode: response.status,
          responseTime,
        };

      } catch (error) {
        const responseTime = Date.now() - startTime;

        if (attempt < this.retryAttempts) {
          this.logger?.(`Retry attempt ${attempt + 1}/${this.retryAttempts} for ${url}`, 'warn');
          await this.delay(this.retryDelay * (attempt + 1));
          continue;
        }

        if (error instanceof Error) {
          if (error.name === 'AbortError') {
            return {
              url,
              success: false,
              error: 'Request timeout',
              responseTime,
            };
          }

          return {
            url,
            success: false,
            error: error.message,
            responseTime,
          };
        }

        return {
          url,
          success: false,
          error: 'Unknown error occurred',
          responseTime,
        };
      }
    }

    // This should never be reached due to the loop structure, but TypeScript needs it
    return {
      url,
      success: false,
      error: 'Max retries exceeded',
      responseTime: Date.now() - startTime,
    };
  }

  /**
   * Utility method to add delay between requests
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Validate URL format
   * 
   * @param url - The URL to validate
   * @returns True if the URL is valid
   */
  static isValidUrl(url: string): boolean {
    try {
      const urlObj = new URL(url);
      return urlObj.protocol === 'http:' || urlObj.protocol === 'https:';
    } catch {
      return false;
    }
  }

  /**
   * Filter out invalid URLs before fetching
   * 
   * @param urls - Array of sitemap URLs to filter
   * @returns Filtered array of valid URLs
   */
  static filterValidUrls(urls: SitemapUrl[]): SitemapUrl[] {
    return urls.filter(url => this.isValidUrl(url.loc));
  }
}

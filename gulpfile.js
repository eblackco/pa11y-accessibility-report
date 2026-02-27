const gulp = require('gulp');
const exec = require('gulp-exec');
const fs = require('fs');
const path = require('path');
const log = require('fancy-log');
const minimist = require('minimist');
const { spawn, execFileSync } = require('child_process');

// Parse command line arguments
const args = minimist(process.argv.slice(2), {
    string: ['config', 'sitemap', 'name', 'transform'],
    default: {
        config: 'pipeline'
    }
});

// Allow overriding the config name below if we generate one from a sitemap
let CONFIG_NAME = args.config;
let generatedConfigPath = null;
let generatedConfigContent = null;
const dryRunRequested = !!args['dry-run'];
const keepGenerated = !!args['keep-generated'];

// If a sitemap URL is provided, call the helper script to extract URLs
if (args.sitemap) {
    try {
        const scriptPath = path.join(__dirname, 'scripts', 'extract_sitemap_urls.sh');
        const out = execFileSync(scriptPath, [args.sitemap], { encoding: 'utf8' }).trim();
        if (!out) {
            throw new Error('No output from sitemap extraction script');
        }

        // Script returns a comma-delimited list of quoted URLs: "url1","url2",...
        let formatted = out;
        if (formatted.startsWith('"') && formatted.endsWith('"')) {
            formatted = formatted.slice(1, -1);
        }
        const urls = formatted.length ? formatted.split('\",\"') : [];
        if (!urls.length) {
            throw new Error('No URLs parsed from sitemap output');
        }

        // Use the provided config as a base if present, otherwise fall back to pipeline
        const baseConfigFile = fs.existsSync(path.join(__dirname, 'config', `${args.config}.config.json`))
            ? path.join(__dirname, 'config', `${args.config}.config.json`)
            : path.join(__dirname, 'config', 'pipeline.config.json');

        const baseConfig = JSON.parse(fs.readFileSync(baseConfigFile, 'utf8'));
        baseConfig.urls = urls;

        const timestamp = Date.now();
        const sitemapConfigName = `sitemap_${timestamp}`;
        const sitemapConfigPath = path.join(__dirname, 'config', `${sitemapConfigName}.config.json`);
        generatedConfigContent = JSON.stringify(baseConfig, null, 4);

        // For dry-run, only write the file if user requested to keep generated configs
        if (dryRunRequested) {
            if (keepGenerated) {
                fs.writeFileSync(sitemapConfigPath, generatedConfigContent, 'utf8');
                generatedConfigPath = sitemapConfigPath;
                CONFIG_NAME = sitemapConfigName;
                log(`Generated sitemap config (kept): ${sitemapConfigPath}`);
            } else {
                // Don't write file; just show the config later in the task
                CONFIG_NAME = sitemapConfigName;
                log(`Generated sitemap config (dry-run, not written): ${sitemapConfigName}`);
            }
        } else {
            fs.writeFileSync(sitemapConfigPath, generatedConfigContent, 'utf8');
            CONFIG_NAME = sitemapConfigName;
            generatedConfigPath = sitemapConfigPath;
            log(`Generated sitemap config: ${sitemapConfigPath}`);
        }
    } catch (err) {
        log.error(`Failed to generate config from sitemap: ${err.message}`);
        process.exit(1);
    }
}

const CONFIG_PATH = path.join(__dirname, 'config', `${CONFIG_NAME}.config.json`);
const REPORTS_DIR = path.join(__dirname, 'reports');
let REPORT_NAME = args.name || CONFIG_NAME;
const JSON_REPORT = path.join(REPORTS_DIR, `${REPORT_NAME}.json`);
const CSV_REPORT = path.join(REPORTS_DIR, `${REPORT_NAME}.csv`);
const SUMMARY_REPORT = path.join(REPORTS_DIR, `${REPORT_NAME}-summary.csv`);

/**
 * Convert pa11y JSON results to flattened CSV format
 */
function jsonToCSV(jsonData) {
    const rows = [];
    rows.push(['URL', 'code', 'type', 'typeCode', 'message', 'context', 'selector', 'runner'].join(','));
    
    for (const [url, issues] of Object.entries(jsonData.results)) {
        for (const issue of issues) {
            const row = [
                `"${url}"`,
                `"${issue.code || ''}"`,
                `"${issue.type || ''}"`,
                issue.typeCode || '',
                `"${(issue.message || '').replace(/"/g, '""')}"`,
                `"${(issue.context || '').replace(/"/g, '""')}"`,
                `"${(issue.selector || '').replace(/"/g, '""')}"`,
                `"${issue.runner || ''}"`,
            ];
            rows.push(row.join(','));
        }
    }
    
    return rows.join('\n');
}

/**
 * Generate summary statistics from pa11y JSON results
 */
function generateSummary(jsonData) {
    const summary = {
        totalUrls: Object.keys(jsonData.results).length,
        totalErrors: jsonData.errors,
        totalPasses: jsonData.passes,
        issuesByCode: {},
        issuesByURL: {},
        issuesByType: {}
    };
    
    for (const [url, issues] of Object.entries(jsonData.results)) {
        summary.issuesByURL[url] = issues.length;
        
        for (const issue of issues) {
            // Count by code
            if (!summary.issuesByCode[issue.code]) {
                summary.issuesByCode[issue.code] = 0;
            }
            summary.issuesByCode[issue.code]++;
            
            // Count by type
            if (!summary.issuesByType[issue.type]) {
                summary.issuesByType[issue.type] = 0;
            }
            summary.issuesByType[issue.type]++;
        }
    }
    
    return summary;
}

/**
 * Create summary CSV from issue statistics
 */
function summaryToCSV(summary) {
    const rows = [];
    
    // Add overview section
    rows.push('# ACCESSIBILITY AUDIT SUMMARY');
    rows.push('');
    rows.push('## Overall Statistics');
    rows.push(`Total URLs Scanned,${summary.totalUrls}`);
    rows.push(`Total Errors Found,${summary.totalErrors}`);
    rows.push(`Total Passes,${summary.totalPasses}`);
    rows.push('');
    
    // Issues by type
    rows.push('## Issues by Type');
    rows.push('Type,Count');
    Object.entries(summary.issuesByType)
        .sort((a, b) => b[1] - a[1])
        .forEach(([type, count]) => {
            rows.push(`"${type}",${count}`);
        });
    rows.push('');
    
    // Top 20 most common issues
    rows.push('## Top Issues (by frequency)');
    rows.push('Issue Code,Count,Percentage');
    const totalIssues = summary.totalErrors;
    Object.entries(summary.issuesByCode)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 20)
        .forEach(([code, count]) => {
            const percentage = ((count / totalIssues) * 100).toFixed(2);
            rows.push(`"${code}",${count},${percentage}%`);
        });
    rows.push('');
    
    // Issues per URL
    rows.push('## Issues per URL');
    rows.push('URL,Issue Count');
    Object.entries(summary.issuesByURL)
        .sort((a, b) => b[1] - a[1])
        .forEach(([url, count]) => {
            rows.push(`"${url}",${count}`);
        });
    
    return rows.join('\n');
}

/**
 * Helper: Execute shell command and return promise
 */
function executeCommand(command) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, { 
            shell: true,
            cwd: __dirname,
            stdio: ['inherit', 'pipe', 'pipe']
        });

        child.on('close', (code) => {
            resolve({ code });
        });

        child.on('error', (err) => {
            reject(err);
        });
    });
}

/**
 * Task: report
 * Merged task: Runs pa11y-ci and immediately converts JSON to CSV
 */
gulp.task('report', async (callback) => {
    try {
        // If dry-run was requested, print the generated config and exit without running pa11y-ci
        if (dryRunRequested) {
            log(`\n-- DRY-RUN: Generated config for '${CONFIG_NAME}' --`);
            if (generatedConfigContent) {
                console.log(generatedConfigContent);
            } else if (generatedConfigPath && fs.existsSync(generatedConfigPath)) {
                console.log(fs.readFileSync(generatedConfigPath, 'utf8'));
            } else {
                log.error('No generated config content available to print.');
            }

            // If user provided a transform file, simulate and print its effects
            if (args.transform) {
                let transformPath = args.transform;
                if (!path.isAbsolute(transformPath)) {
                    const attempt1 = path.join(__dirname, transformPath);
                    const attempt2 = path.join(__dirname, 'transform', transformPath);
                    if (fs.existsSync(attempt1)) transformPath = attempt1;
                    else if (fs.existsSync(attempt2)) transformPath = attempt2;
                }

                if (!fs.existsSync(transformPath)) {
                    log.error(`Transform file not found: ${transformPath}`);
                } else {
                    let transforms;
                    try {
                        transforms = JSON.parse(fs.readFileSync(transformPath, 'utf8'));
                    } catch (e) {
                        log.error(`Failed to parse transform file: ${e.message}`);
                        transforms = null;
                    }

                    if (transforms && Array.isArray(transforms)) {
                        log(`\n-- DRY-RUN: Transform simulation from ${transformPath} --`);

                        // Try to obtain URLs to simulate against from generated config or existing config file
                        let urls = null;
                        try {
                            const cfgContent = generatedConfigContent || (fs.existsSync(CONFIG_PATH) ? fs.readFileSync(CONFIG_PATH, 'utf8') : null);
                            if (cfgContent) {
                                const cfg = JSON.parse(cfgContent);
                                if (Array.isArray(cfg.urls)) urls = cfg.urls;
                            }
                        } catch (e) {
                            // ignore parse errors
                        }

                        // If we have URLs, show mappings for those URLs; otherwise show configured transforms
                        if (urls && urls.length) {
                            for (const u of urls) {
                                let transformed = u;
                                for (const t of transforms) {
                                    if (t && t.source && t.destination && transformed.includes(t.source)) {
                                        transformed = transformed.split(t.source).join(t.destination);
                                    }
                                }
                                if (transformed !== u) {
                                    console.log(`${u} -> ${transformed}`);
                                }
                            }
                        } else {
                            // No URLs available to simulate; just print the transform pairs
                            transforms.forEach(t => {
                                if (t && t.source && t.destination) {
                                    console.log(`${t.source} -> ${t.destination}`);
                                }
                            });
                        }
                    }
                }
            }

            // If user asked to keep generated configs and we wrote a file earlier, leave it.
            // Otherwise don't write or keep any temporary file.
            if (generatedConfigPath && !keepGenerated) {
                try {
                    fs.unlinkSync(generatedConfigPath);
                    log(`Removed generated config: ${generatedConfigPath}`);
                } catch (e) {
                    // If file wasn't written this run, ignore.
                }
            }

            callback();
            return;
        }

        // Validate config file exists
        if (!fs.existsSync(CONFIG_PATH)) {
            log.error(`Config file not found: ${CONFIG_PATH}`);
            throw new Error(`Config file not found: ${CONFIG_PATH}`);
        }

        // Ensure reports directory exists
        if (!fs.existsSync(REPORTS_DIR)) {
            fs.mkdirSync(REPORTS_DIR, { recursive: true });
        }

        log(`Running pa11y-ci with config: ${CONFIG_NAME}`);
        log(`Output: ${JSON_REPORT}`);

        // Run pa11y-ci and keep only first JSON object
        await executeCommand(`pa11y-ci --config ${CONFIG_PATH} --json 2>/dev/null > "${JSON_REPORT}.tmp"`);
        
        // Extract only the first valid JSON object
        const rawOutput = fs.readFileSync(`${JSON_REPORT}.tmp`, 'utf8');
        let jsonStr = '';
        let braceCount = 0;
        for (let i = 0; i < rawOutput.length; i++) {
            jsonStr += rawOutput[i];
            if (rawOutput[i] === '{') braceCount++;
            if (rawOutput[i] === '}') braceCount--;
            if (braceCount === 0 && jsonStr.trim().length > 0) break;
        }
        fs.writeFileSync(JSON_REPORT, jsonStr);
        fs.unlinkSync(`${JSON_REPORT}.tmp`);

        // Check if JSON was created
        if (!fs.existsSync(JSON_REPORT)) {
            throw new Error('Failed to create JSON report');
        }

        const stats = fs.statSync(JSON_REPORT);
        log(`✓ JSON report created: ${JSON_REPORT} (${stats.size} bytes)`);

        // Read and parse JSON
        const jsonData = JSON.parse(fs.readFileSync(JSON_REPORT, 'utf8'));

        // If a transform file was provided, apply URL replacements
        if (args.transform) {
            let transformPath = args.transform;

            // Resolve common relative locations: as given, ./<path>, or ./transform/<file>
            if (!path.isAbsolute(transformPath)) {
                const attempt1 = path.join(__dirname, transformPath);
                const attempt2 = path.join(__dirname, 'transform', transformPath);
                if (fs.existsSync(attempt1)) transformPath = attempt1;
                else if (fs.existsSync(attempt2)) transformPath = attempt2;
            }

            if (!fs.existsSync(transformPath)) {
                throw new Error(`Transform file not found: ${transformPath}`);
            }

            let transforms;
            try {
                transforms = JSON.parse(fs.readFileSync(transformPath, 'utf8'));
            } catch (e) {
                throw new Error(`Failed to parse transform file: ${e.message}`);
            }

            if (!Array.isArray(transforms)) {
                throw new Error('Transform file must be a JSON array of {source,destination} objects');
            }

            log(`Applying ${transforms.length} URL transform(s) from: ${transformPath}`);

            // Apply each transform mapping to the jsonData.results keys
            for (const t of transforms) {
                if (!t || !t.source || !t.destination) continue;

                // Work on a snapshot of keys to allow deleting/moving keys safely
                const keys = Object.keys(jsonData.results || {});
                for (const k of keys) {
                    if (k.includes(t.source)) {
                        const newKey = k.split(t.source).join(t.destination);
                        if (!jsonData.results[newKey]) jsonData.results[newKey] = [];
                        jsonData.results[newKey] = jsonData.results[newKey].concat(jsonData.results[k]);
                        delete jsonData.results[k];
                        log(`  - ${k} -> ${newKey}`);
                    }
                }
            }
        }

        // Generate detailed CSV from JSON
        log(`Transforming JSON to detailed CSV...`);
        const csvContent = jsonToCSV(jsonData);
        fs.writeFileSync(CSV_REPORT, csvContent);

        const csvStats = fs.statSync(CSV_REPORT);
        const csvLineCount = csvContent.split('\n').length - 1;
        log(`✓ Detailed CSV report created: ${CSV_REPORT}`);
        log(`  File size: ${csvStats.size} bytes`);
        log(`  Total rows: ${csvLineCount}`);

        // Generate summary report
        log(`Generating summary statistics...`);
        const summary = generateSummary(jsonData);
        const summaryContent = summaryToCSV(summary);
        fs.writeFileSync(SUMMARY_REPORT, summaryContent);

        const summaryStats = fs.statSync(SUMMARY_REPORT);
        log(`✓ Summary report created: ${SUMMARY_REPORT}`);
        log(`  File size: ${summaryStats.size} bytes`);

        log(`\n✓ Accessibility scan and report generation complete!`);
        log(`  Config: ${CONFIG_NAME}`);
        log(`  JSON Report: ${JSON_REPORT}`);
        log(`  Detailed CSV: ${CSV_REPORT} (${csvLineCount} issues)`);
        log(`  Summary Report: ${SUMMARY_REPORT}`);
        log(`\n  Total Errors: ${jsonData.errors}`);
        log(`  Total Passes: ${jsonData.passes}`);
        log(`  URLs Scanned: ${summary.totalUrls}`);
        
        // Cleanup generated config if one was created from a sitemap and user didn't request keeping it
        if (generatedConfigPath && !keepGenerated) {
            try {
                fs.unlinkSync(generatedConfigPath);
                log(`Removed generated config: ${generatedConfigPath}`);
            } catch (e) {
                log.error(`Failed to remove generated config: ${e.message}`);
            }
        }

        callback();
    } catch (error) {
        log.error(`Error: ${error.message}`);
        // Attempt cleanup on error as well (respect --keep-generated)
        if (generatedConfigPath && !keepGenerated) {
            try {
                fs.unlinkSync(generatedConfigPath);
                log(`Removed generated config: ${generatedConfigPath}`);
            } catch (e) {
                log.error(`Failed to remove generated config: ${e.message}`);
            }
        }

        callback(error);
    }
});

/**
 * Task: combine
 * Combines all full CSV reports (excluding summary reports) into a single combined CSV
 */
gulp.task('combine', async (callback) => {
    try {
        // Ensure reports directory exists
        if (!fs.existsSync(REPORTS_DIR)) {
            log.error(`Reports directory not found: ${REPORTS_DIR}`);
            callback(new Error(`Reports directory not found: ${REPORTS_DIR}`));
            return;
        }

        // Find all CSV files that are not summary reports
        const csvFiles = fs.readdirSync(REPORTS_DIR)
            .filter(file => file.endsWith('.csv') && !file.endsWith('-summary.csv'))
            .map(file => path.join(REPORTS_DIR, file));

        if (csvFiles.length === 0) {
            log.error('No full CSV reports found to combine');
            callback(new Error('No full CSV reports found to combine'));
            return;
        }

        log(`Found ${csvFiles.length} CSV report(s) to combine`);

        const combinedRows = [];
        let headerIncluded = false;

        for (const csvFile of csvFiles) {
            const content = fs.readFileSync(csvFile, 'utf8');
            const lines = content.split('\n').filter(line => line.trim());

            if (lines.length === 0) continue;

            if (!headerIncluded) {
                // Include header from first file
                combinedRows.push(lines[0]);
                headerIncluded = true;
            }

            // Skip header for subsequent files and add data rows
            const dataLines = headerIncluded && lines.length > 1 ? lines.slice(1) : lines;
            combinedRows.push(...dataLines);

            log(`  Added ${dataLines.length} rows from ${path.basename(csvFile)}`);
        }

        const combinedContent = combinedRows.join('\n');
        const combinedReportPath = path.join(REPORTS_DIR, 'combined.csv');

        fs.writeFileSync(combinedReportPath, combinedContent);

        const stats = fs.statSync(combinedReportPath);
        const totalRows = combinedRows.length - 1; // Subtract header row

        log(`✓ Combined CSV report created: ${combinedReportPath}`);
        log(`  File size: ${stats.size} bytes`);
        log(`  Total rows: ${totalRows}`);
        log(`  Files combined: ${csvFiles.length}`);

        callback();
    } catch (error) {
        log.error(`Error combining reports: ${error.message}`);
        callback(error);
    }
});
gulp.task('default', async (callback) => {
    console.log(`
╔═══════════════════════════════════════════════════════════════════╗
║                    PA11Y Accessibility Scanner                    ║
╚═══════════════════════════════════════════════════════════════════╝

Usage:
  gulp report [--config <config_name>] [--name <report_name>] [--transform <transform_file_name>]
  or 
  gulp report --sitemap <url_or_path_to_local_XML_file> [--name <report_name>]
    [--transform <transform_file_name>] [--dry-run --keep-generated]

Available configurations:
`);
    
    const configDir = path.join(__dirname, 'config');
    const configs = fs.readdirSync(configDir)
        .filter(f => f.endsWith('.config.json'))
        .map(f => f.replace('.config.json', ''));
    
    configs.forEach(config => {
        console.log(`  - ${config}`);
    });

    console.log(`
Examples:
  # run default config pipeline.config.json
  gulp report

  # run config my_config.config.json
  gulp report --config my_config

  # run with custom report name
  gulp report --name my_custom_report

  # run config with custom report name
  gulp report --config my_config --name my_custom_report

  # generate dynamic config file against sitemap and run report,
  # discarding the config file afterward
  gulp report --sitemap https://www.example.com/sitemap.xml

  # generate dynamic config file against sitemap and run report,
  # keeping the config file sitemap_<timestamp>.config.json
  gulp report --sitemap https://www.example.com/sitemap.xml --keep-generated

  # generate dynamic config and output to standard out without
  # running the report
  gulp report --sitemap https://www.example.com/sitemap.xml --dry-run

  # generate dynamic config file against sitemap, applying the specified
  # transform file (see README) to the list of URLs
  gulp report --sitemap https://www.example.com/sitemap.xml
    --transform example.transform.json

  # combine all existing full CSV reports into combined.csv
  gulp combine

Tasks:
  gulp report    - Run pa11y-ci scan and convert to CSV (combined task)
  gulp combine   - Combine all full CSV reports into a single combined.csv file
    `);
    
    callback();
});

# PA11Y Accessibility Scanner - Gulp Pipeline

This Gulp-based pipeline runs pa11y-ci accessibility scans against a configured set of URLs or given sitemap and automatically transforms the results into comprehensive and summary CSV files for analysis.

## Dependencies

* NPM (tested in Node v24.11.0 / NPM v11.6.1)

## Setup

Run `npm install` to install the dependencies in folder node_modules/.

If using the `--sitemap` flag, ensure the Bash script scripts/extract_sitemap_urls.sh is executable.

## Usage
Replace `gulp report` with `npm run report --` if it's necessary to run the scan as an NPM script.

### `gulp report --config <config_name>`
Runs the complete pipeline:
1. Executes pa11y-ci scan using the specified configuration
2. Generates a JSON report in the `reports/` directory
3. Transforms the JSON report into a per-issue CSV file for analysis
4. Parses the JSON report, producing a CSV summary with total counts per issue and issue count per page

**Output files:**
- `reports/<config_name>.json` - Raw pa11y-ci results
- `reports/<config_name>.csv` - Flattened CSV with one row per issue
- `reports/<config_name>-summary.csv` - CSV summary report

### `gulp report --sitemap <url_or_path_to_local_XML_file> [--dry-run] [--keep-generated] [--name]`
Runs the complete pipeline:
1. Executes pa11y-ci scan by creating a dynamic config file using the specified URL or path to local XML file
2. Generates a JSON report in the `reports/` directory
3. Transforms the JSON report into a per-issue CSV file for analysis
4. Parses the JSON report, producing a CSV summary with total counts per issue and issue count per page

**Optional parameters:**
- `--dry-run`: Generate dynamic config file against the given sitemap and write to standard output without running the report.
- `--keep-generated`: Generate dynamic config file against the given sitemap and run report while keeping the generated config file, which is written to `config/sitemap_<UNIX_timestamp>.config.json`. Can be used in combination with `--dry-run` to generate the config file without running the report -- useful if you need to edit the configuration first.
- `--name`: Save JSON, CSV and CSV summary with a custom name, rather than `sitemap_<UNIX_timestamp>`.
- `--transform`: Transform URLs based on the given mapping file located in the `transform/` directory (see [Transform Files](#transform-files) below).

**Output files:**
- `reports/sitemap_<UNIX_timestamp>.json` - Raw pa11y-ci results
- `reports/sitemap_<UNIX_timestamp>.csv` - Flattened CSV with one row per issue
- `reports/sitemap_<UNIX_timestamp>-summary.csv` - CSV summary report

### `gulp combine`
Combines all full CSV reports in reports/ into a single combined.csv file.

## CSV Output Format

The generated CSV file contains the following columns:

| Column | Description |
|--------|-------------|
| URL | The page URL that was scanned |
| code | WCAG violation code (e.g., `WCAG2AA.Principle1.Guideline1_4...`) |
| type | Issue type (e.g., `error`, `warning`, `notice`) |
| typeCode | Numeric type code |
| message | Detailed message about the accessibility issue |
| context | HTML context where the issue was found |
| selector | CSS selector pointing to the problematic element |
| runner | Tool that detected the issue (e.g., `htmlcs`) |

Each row represents a single accessibility issue found during the scan.

## Configuration Files

Configuration files are located in the `config/` directory. Each file specifies:
- A list of URLs to scan
- Chrome launch options (e.g., SSL error handling)
- Reporting format (always JSON for this pipeline)

Example structure:
```json
{
  "defaults": {
    "chromeLaunchConfig": {
      "ignoreHTTPSErrors": true
    },
    "reporters": ["json"]
  },
  "urls": [
    "https://example.com/page1",
    "https://example.com/page2"
  ]
}
```

## Transform Files

The list of URLs in a configuration file (whether fed directly or from a sitemap) can be transformed such that the protocol and domain is replaced with another one. A use case is taking a production sitemap and transforming the list of URLs to those corresponding to a lower environment like stage, QA, dev, or local.

This method can be used to pass a basic authentication username and password.

Transformation mapping files should be placed in the `transform/` directory and have filename `*.transform.json`. Each file specifies a JSON array of `source` to `destination` mappings.

Example structure:
```json
[
    {
        "source": "https://www.example.com",
        "destination": "user:pass@https://stage.example.com"
    },
    {
        "source": "https://www.example2.com",
        "destination": "https://www-stage.example2.com"
    }
]
```

Example transformations:
- `https://www.example.com/example-page` becomes `user:pass@https://stage.example.com/example-page`
- `https://www.example2.com/path/to/page` becomes `https://www-stage.example2.com/path/to/page`

## Requirements

All dependencies are installed via NPM package.json:
- `gulp` - Task runner
- `pa11y-ci` - Accessibility testing CLI
- `jq` - JSON query and transformation tool
- `gulp-exec` - Execute shell commands in Gulp tasks
- `fancy-log` - Colored logging
- `minimist` - Command-line argument parsing

## Notes

- pa11y-ci scans can take several minutes to an hour+ depending on the number of URLs
- Results are accumulated in the reports directory for comparison over time
- CSV files can be easily imported into spreadsheet applications or data analysis tools

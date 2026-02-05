#!/bin/bash

# Extract URLs from an XML sitemap and output as comma-delimited list with double quotes
# Usage: ./extract_sitemap_urls.sh <sitemap_url_or_file> [output_file]

if [ $# -lt 1 ]; then
    echo "Usage: $0 <sitemap_url_or_file> [output_file]"
    echo "Example: $0 https://example.com/sitemap.xml"
    echo "Example: $0 sitemap.xml urls.txt"
    exit 1
fi

input="$1"
output_file="${2:-}"

# Function to extract URLs from XML sitemap
extract_urls() {
    local source="$1"

    # Check if input is a URL or file
    if [[ "$source" =~ ^https?:// ]]; then
        # Prefer wget; fall back to curl if wget isn't available
        if command -v wget >/dev/null 2>&1; then
            wget -q -O - "$source" | sed -n 's|.*<loc>\([^<]*\)</loc>.*|\1|p' || {
                echo "Error: Failed to fetch or parse sitemap from URL (wget)" >&2
                return 1
            }
        elif command -v curl >/dev/null 2>&1; then
            curl -s "$source" | sed -n 's|.*<loc>\([^<]*\)</loc>.*|\1|p' || {
                echo "Error: Failed to fetch or parse sitemap from URL (curl)" >&2
                return 1
            }
        else
            echo "Error: Neither 'wget' nor 'curl' is available to fetch the sitemap" >&2
            return 1
        fi
    elif [ -f "$source" ]; then
        # Parse XML from file
        sed -n 's|.*<loc>\([^<]*\)</loc>.*|\1|p' "$source" || {
            echo "Error: Failed to parse sitemap from file" >&2
            return 1
        }
    else
        echo "Error: Input must be a valid URL or file path" >&2
        return 1
    fi
}

# Extract URLs and format as comma-delimited list with double quotes
urls=$(extract_urls "$input" 2>/dev/null)

if [ -z "$urls" ]; then
    echo "Error: No URLs found in sitemap" >&2
    exit 1
fi

# Convert to comma-delimited with double quotes
formatted_urls=$(echo "$urls" | paste -sd ',' - | sed 's/,/","/g' | sed 's/^/"/;s/$/"/')

# Output to file or stdout
if [ -n "$output_file" ]; then
    echo "$formatted_urls" > "$output_file"
    echo "URLs extracted to: $output_file"
else
    echo "$formatted_urls"
fi

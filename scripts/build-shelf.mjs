#!/usr/bin/env node
// Puts the shelf at the front of the built site, beside the written catalog.
//
//   public/                  the shelf (copied from shelf/)
//   public/catalog/          the written catalog, built first by Quartz:
//                            npx quartz build -o public/catalog
//   public/<old-page>.html   a forwarding page for every address a catalog page
//                            had while the catalog was the whole site
//   public/404.html          forwards any other old address into the catalog
//   public/index.xml         the catalog's feed and sitemap, kept at the addresses
//   public/sitemap.xml       they had, for readers that cannot follow a forwarding page
//
// Usage: node scripts/build-shelf.mjs [--out public]

import { cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const flag = process.argv.indexOf("--out")
const out = path.resolve(root, flag > 0 ? process.argv[flag + 1] : "public")
const shelf = path.join(root, "shelf")
const content = path.join(root, "content")

const escapeHtml = (text) =>
  String(text).replace(
    /[&<>"]/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch],
  )

/** Every Markdown page under content/, as the address Quartz gives it. */
async function pageSlugs(directory, prefix = "") {
  const slugs = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith(".")) continue
    if (entry.isDirectory()) {
      slugs.push(...(await pageSlugs(path.join(directory, entry.name), `${prefix}${entry.name}/`)))
    } else if (entry.name.endsWith(".md")) {
      const name = entry.name.slice(0, -3)
      slugs.push({
        file: path.join(directory, entry.name),
        slug: `${prefix}${name}`
          .replace(/\s/g, "-")
          .replace(/&/g, "-and-")
          .replace(/%/g, "-percent")
          .replace(/[?#]/g, ""),
      })
    }
  }
  return slugs
}

async function pageTitle(file, fallback) {
  const text = await readFile(file, "utf8")
  const title = /^title:\s*["']?(.+?)["']?\s*$/m.exec(text.split(/^---\s*$/m)[1] ?? "")
  return title ? title[1] : fallback
}

/**
 * Where the front of the site is, from the catalog's baseUrl: its full address
 * ("https://host/chabad-library/", empty when no baseUrl is set) and its path on
 * that host ("/chabad-library/").
 */
async function siteFront() {
  const config = await readFile(path.join(root, "quartz.config.yaml"), "utf8")
  const base = /^\s*baseUrl:\s*["']?([^"'\s#]+)/m.exec(config)?.[1] ?? ""
  const front = base.replace(/\/catalog\/?$/, "").replace(/\/$/, "")
  const slash = front.indexOf("/")
  return {
    url: front ? `https://${front}/` : "",
    path: `${slash < 0 ? "" : front.slice(slash)}/`,
  }
}

/** The catalog's sitemap with the front of the site listed first. */
function withFront(sitemap, url) {
  if (!url || sitemap.includes(`<loc>${escapeHtml(url)}</loc>`)) return sitemap
  return sitemap.replace(
    /<urlset[^>]*>/,
    (open) => `${open}<url>\n    <loc>${escapeHtml(url)}</loc>\n  </url>`,
  )
}

function forwardingPage(title, target) {
  const safe = escapeHtml(target)
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <meta name="robots" content="noindex" />
    <meta http-equiv="refresh" content="0; url=${safe}" />
    <script>
      location.replace(${JSON.stringify(target)} + location.search + location.hash)
    </script>
  </head>
  <body>
    <p>This page is now part of the written catalog: <a href="${safe}">${escapeHtml(title)}</a>.</p>
  </body>
</html>
`
}

function notFoundPage(base) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Not found \u00B7 Chabad Library</title>
    <meta name="robots" content="noindex" />
    <meta name="color-scheme" content="dark" />
    <script>
      // Pages that lived at the top of the site before the shelf are in catalog/ now.
      ;(function () {
        var base = ${JSON.stringify(base)}
        var path = location.pathname
        if (path.indexOf(base) !== 0) return
        var rest = path.slice(base.length)
        if (!rest || rest.indexOf("catalog/") === 0) return
        location.replace(base + "catalog/" + rest + location.search + location.hash)
      })()
    </script>
    <style>
      html,
      body {
        height: 100%;
      }
      body {
        margin: 0;
        display: grid;
        place-content: center;
        gap: 18px;
        padding: 24px;
        box-sizing: border-box;
        background: radial-gradient(ellipse 105% 78% at 50% 44%, #541a26, #300e16 54%, #18070b);
        color: #ecd39e;
        font-family: Georgia, "Times New Roman", serif;
        text-align: center;
      }
      h1 {
        margin: 0;
        font-size: clamp(30px, 6vw, 56px);
        font-weight: 400;
        line-height: 1.1;
      }
      p {
        margin: 0;
        font:
          13px/1.6 ui-monospace,
          Menlo,
          Consolas,
          monospace;
        letter-spacing: 0.09em;
        text-transform: uppercase;
      }
      a {
        color: inherit;
        margin: 0 10px;
      }
    </style>
  </head>
  <body>
    <h1>Nothing stands at this address.</h1>
    <p>
      <a href="${escapeHtml(base)}">[ The shelf ]</a>
      <a href="${escapeHtml(base)}catalog/">[ The written catalog ]</a>
    </p>
  </body>
</html>
`
}

async function main() {
  const data = path.join(shelf, "data", "books.json")
  if (!(await stat(data).catch(() => null))) {
    throw new Error("shelf/data/books.json is missing. Run: node scripts/build-shelf-data.mjs")
  }
  await mkdir(out, { recursive: true })
  // Notes for people working on the shelf, and files whose names start with an
  // underscore, are not part of the site.
  await cp(shelf, out, {
    recursive: true,
    filter: (source) => {
      const name = path.basename(source)
      // The overviews are already in data/books.json; their source stays in the repository.
      return !name.startsWith("_") && name !== "README.md" && name !== "overviews"
    },
  })

  const pages = (await pageSlugs(content)).filter((page) => page.slug !== "index")
  for (const page of pages) {
    const depth = page.slug.split("/").length - 1
    const target = `${"../".repeat(depth)}catalog/${page.slug.replace(/(^|\/)index$/, "$1")}`
    const file = path.join(out, `${page.slug}.html`)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, forwardingPage(await pageTitle(page.file, page.slug), target))
  }
  const front = await siteFront()
  await writeFile(path.join(out, "404.html"), notFoundPage(front.path))

  // A feed reader or a search engine asks for these two by address and does not
  // follow a forwarding page, so they stay where they were.
  const kept = []
  for (const name of ["index.xml", "sitemap.xml"]) {
    const text = await readFile(path.join(out, "catalog", name), "utf8").catch(() => null)
    if (text === null) continue
    await writeFile(
      path.join(out, name),
      name === "sitemap.xml" ? withFront(text, front.url) : text,
    )
    kept.push(name)
  }

  const catalog = await stat(path.join(out, "catalog", "index.html")).catch(() => null)
  console.log(`Shelf copied to ${path.relative(root, out) || "."}/`)
  console.log(`Forwarding pages written: ${pages.length}`)
  if (kept.length) console.log(`Kept at their old addresses: ${kept.join(", ")}`)
  if (!catalog) {
    console.warn(
      "Note: no written catalog at catalog/ yet. Build it first: npx quartz build -o public/catalog",
    )
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exit(1)
})

import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

// Emits native/campaign_content.blood from the TypeScript campaign content so
// the native build carries the same countries, sectors, stories and operation
// tables without a runtime asset. Re-run after changing the reference content.
const out = process.argv[2] ?? 'native/campaign_content.blood';
const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});

function literal(text) {
  if (text.includes('\n') || text.includes('\r')) throw new Error(`multi-line string: ${text.slice(0, 40)}`);
  if (text.includes('"#')) throw new Error(`raw delimiter in string: ${text.slice(0, 40)}`);
  return `r#"${text}"#`;
}

try {
  const { CAMPAIGNS, CAMPAIGN_COUNTRIES } = await server.ssrLoadModule('/src/content/campaigns.ts');
  const { CAMPAIGN_STORIES, STORY_NOTE } = await server.ssrLoadModule('/src/content/campaign-story.ts');
  const { OPERATION_SECTORS, ASSAULT_SECTORS } = await server.ssrLoadModule('/src/content/operations.ts');
  const lines = [];
  lines.push('namespace lastline');
  lines.push('');
  lines.push('// Generated from src/content/campaigns.ts, campaign-story.ts and operations.ts');
  lines.push('// by scripts/reference/export-campaign.mjs. Do not edit by hand.');
  lines.push('');
  const matchByCountry = (name, valueOf, type) => {
    lines.push(`priv fn ${name}(country: u8) -> ${type} {`);
    lines.push('    match country {');
    CAMPAIGN_COUNTRIES.forEach((country, id) => {
      lines.push(`        ${id} => ${literal(valueOf(CAMPAIGNS[country], CAMPAIGN_STORIES[country]))},`);
    });
    lines.push('        _ => r#""#,');
    lines.push('    }');
    lines.push('}');
    lines.push('');
  };
  lines.push(`priv fn campaign_country_count() -> u64 { ${CAMPAIGN_COUNTRIES.length} }`);
  lines.push('');
  matchByCountry('campaign_country_name', (campaign) => campaign.name, 'str');
  matchByCountry('campaign_country_description', (campaign) => campaign.description, 'str');
  matchByCountry('campaign_story_title', (_campaign, story) => story.title, 'str');
  matchByCountry('campaign_story_premise', (_campaign, story) => story.premise, 'str');
  matchByCountry('campaign_story_aftermath', (_campaign, story) => story.aftermath, 'str');
  lines.push(`priv fn campaign_story_note() -> str { ${literal(STORY_NOTE)} }`);
  lines.push('');

  const matchByCountryIndex = (name, value, type, fallback) => {
    lines.push(`priv fn ${name}(country: u8, index: u64) -> ${type} {`);
    lines.push('    match country {');
    CAMPAIGN_COUNTRIES.forEach((country, id) => {
      const items = value(CAMPAIGNS[country], CAMPAIGN_STORIES[country]);
      lines.push(`        ${id} => match index {`);
      items.forEach((item, index) => {
        lines.push(`            ${index} => ${item},`);
      });
      lines.push(`            _ => ${fallback},`);
      lines.push('        },');
    });
    lines.push(`        _ => ${fallback},`);
    lines.push('    }');
    lines.push('}');
    lines.push('');
  };
  matchByCountryIndex('campaign_sector_label', (campaign) => campaign.sectors.map((sector) => literal(sector.label)), 'str', '""');
  matchByCountryIndex('campaign_sector_language', (campaign) => campaign.sectors.map((sector) => literal(sector.language)), 'str', '""');
  matchByCountryIndex('campaign_sector_size', (campaign) => campaign.sectors.map((sector) => literal(sector.size)), 'str', '"small"');
  matchByCountryIndex('campaign_sector_setting', (campaign) => campaign.sectors.map((sector) => `${sector.setting}`), 'u64', '0');
  matchByCountryIndex('campaign_chapter_title', (_campaign, story) => story.chapters.map((chapter) => literal(chapter.title)), 'str', '""');
  matchByCountryIndex('campaign_chapter_period', (_campaign, story) => story.chapters.map((chapter) => literal(chapter.period)), 'str', '""');
  matchByCountryIndex('campaign_chapter_context', (_campaign, story) => story.chapters.map((chapter) => literal(chapter.context)), 'str', '""');
  matchByCountryIndex('campaign_chapter_orders', (_campaign, story) => story.chapters.map((chapter) => literal(chapter.orders)), 'str', '""');
  matchByCountryIndex('campaign_chapter_source_title', (_campaign, story) => story.chapters.map((chapter) => literal(chapter.source.title)), 'str', '""');
  matchByCountryIndex('campaign_chapter_source_url', (_campaign, story) => story.chapters.map((chapter) => literal(chapter.source.url)), 'str', '""');
  matchByCountryIndex('campaign_chapter_seasons', (_campaign, story) => story.chapters.map((chapter) => `[${chapter.seasons.map(literal).join(', ')}]`), 'Vec<str>', '[]');

  lines.push('priv fn campaign_sector_count(country: u8) -> u64 {');
  lines.push('    match country {');
  CAMPAIGN_COUNTRIES.forEach((country, id) => lines.push(`        ${id} => ${CAMPAIGNS[country].sectors.length},`));
  lines.push('        _ => 0,');
  lines.push('    }');
  lines.push('}');
  lines.push('');
  lines.push('priv fn campaign_chapter_count(country: u8) -> u64 {');
  lines.push('    match country {');
  CAMPAIGN_COUNTRIES.forEach((country, id) => lines.push(`        ${id} => ${CAMPAIGN_STORIES[country].chapters.length},`));
  lines.push('        _ => 0,');
  lines.push('    }');
  lines.push('}');
  lines.push('');
  for (const [kind, tiers] of [['operation', OPERATION_SECTORS], ['assault', ASSAULT_SECTORS]]) {
    lines.push(`priv fn ${kind}_sector_count() -> u64 { ${tiers.length} }`);
    lines.push(`priv fn ${kind}_sector_title(index: u64) -> str {`);
    lines.push('    match index {');
    tiers.forEach((tier, i) => lines.push(`        ${i} => ${literal(tier.title)},`));
    lines.push('        _ => "",');
    lines.push('    }');
    lines.push('}');
    lines.push(`priv fn ${kind}_sector_waves(index: u64) -> u64 {`);
    lines.push('    match index {');
    tiers.forEach((tier, i) => lines.push(`        ${i} => ${tier.waves},`));
    lines.push('        _ => 0,');
    lines.push('    }');
    lines.push('}');
    lines.push(`priv fn ${kind}_sector_hold_seconds(index: u64) -> u64 {`);
    lines.push('    match index {');
    tiers.forEach((tier, i) => lines.push(`        ${i} => ${tier.holdSeconds},`));
    lines.push('        _ => 0,');
    lines.push('    }');
    lines.push('}');
    lines.push('');
  }
  writeFileSync(out, lines.join('\n'));
  console.log(`Wrote ${out} with ${CAMPAIGN_COUNTRIES.length} countries`);
} finally {
  await server.close();
}

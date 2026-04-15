'use strict';

const Anthropic = require('@anthropic-ai/sdk');
const logger = require('../utils/logger');

const client = new Anthropic.Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-4-6';

/**
 * EXTRACTOR
 *
 * Sends a screenshot to Claude vision and returns structured JSON.
 * This module is domain-agnostic — the domain provides its own extraction
 * prompt, so the same extractor works for transport, meals, expenses, etc.
 *
 * @param {Buffer} imageBuffer
 * @param {string} mimeType       - e.g. 'image/jpeg'
 * @param {string} domainPrompt   - extraction prompt from the active domain
 * @returns {Promise<{ extracted: Object, rawText: string }>}
 */
async function extractFromImage(imageBuffer, mimeType, domainPrompt) {
  const base64 = imageBuffer.toString('base64');

  logger.debug('Sending image to Claude for extraction', {
    model: MODEL,
    bytes: imageBuffer.length,
    mimeType,
  });

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 1024,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: mimeType,
              data: base64,
            },
          },
          {
            type: 'text',
            text: domainPrompt,
          },
        ],
      },
    ],
  });

  const rawText = response.content[0].text.trim();
  logger.debug('Raw extraction response received', { rawText });

  const extracted = parseJson(rawText);
  return { extracted, rawText };
}

/**
 * Safely parses the JSON response from Claude.
 * Falls back to a zeroed-out result if parsing fails, so the pipeline
 * can continue and flag the record as NEEDS_REVIEW instead of crashing.
 */
function parseJson(rawText) {
  try {
    // Strip markdown code fences if Claude returned them despite instructions
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();

    return JSON.parse(cleaned);
  } catch (err) {
    logger.error('Failed to parse extraction JSON — returning empty result', {
      error: err.message,
      rawText,
    });

    // Return a safe fallback so the pipeline doesn't crash
    return {
      confidence: 0,
      field_confidence: {},
      notes: 'Parser returned invalid JSON — manual review required',
    };
  }
}

module.exports = { extractFromImage };

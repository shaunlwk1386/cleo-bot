'use strict';

/**
 * DOMAIN REGISTRY
 *
 * All active domains are registered here.
 * The pipeline looks up domains from this registry by name.
 *
 * To add a new domain:
 *   1. Create src/domains/<name>/index.js following the transport template
 *   2. Add one line below: <name>: require('./<name>'),
 *   3. That's it — the pipeline picks it up automatically.
 */
const registry = {
  transport: require('./transport'),

  // Future domains — uncomment when ready:
  // meals:     require('./meals'),
  // expenses:  require('./expenses'),
  // invoices:  require('./invoices'),
};

/**
 * Returns a domain by name. Throws if not found.
 * @param {string} name
 */
function getDomain(name) {
  const domain = registry[name];
  if (!domain) {
    throw new Error(`Unknown domain: "${name}". Registered domains: ${Object.keys(registry).join(', ')}`);
  }
  return domain;
}

/**
 * Returns the default domain used when no domain is explicitly selected.
 * Right now that's transport — Molly's primary skill.
 */
function getDefaultDomain() {
  return registry.transport;
}

/**
 * Returns all registered domain names.
 */
function listDomains() {
  return Object.keys(registry);
}

module.exports = { getDomain, getDefaultDomain, listDomains };

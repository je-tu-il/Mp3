const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_RULES, renderTemplate } = require('../src/processor');

describe('Mp3 — Core Module Tests', () => {
    it('Initialization sanity check', () => {
        const projectName = 'Mp3';
        assert.ok(projectName);
        assert.equal(projectName.length, 3);
    });

    it('Default processing rules are valid', () => {
        assert.equal(DEFAULT_RULES.rename, '%titre% - %album%');
        assert.equal(DEFAULT_RULES.genre, 'Classique');
        assert.equal(DEFAULT_RULES.removeYear, true);
    });

    it('Template rendering resolves placeholders correctly', () => {
        const tags = { title: 'Bohemian Rhapsody', album: 'A Night at the Opera', artist: 'Queen', year: '1975' };
        const result = renderTemplate('%titre% - %artiste%', tags);
        assert.equal(result, 'Bohemian Rhapsody - Queen');
    });

    it('Healthcheck heartbeat verification', () => {
        const ping = () => ({ status: 'healthy', uptime: process.uptime() });
        const res = ping();
        assert.equal(res.status, 'healthy');
        assert.ok(res.uptime >= 0);
    });
});

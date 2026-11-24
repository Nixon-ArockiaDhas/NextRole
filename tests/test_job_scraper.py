import importlib.util
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('job_scraper', Path(__file__).resolve().parents[1] / 'scripts/job_scraper.py')
scraper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scraper)

PROFILE = {'role': 'Senior UI/UX Designer', 'skills': 'Figma, prototyping', 'location': 'Chennai', 'years': 6}
JOB = {'title': 'Senior Product Designer', 'company': 'Example', 'location': 'Chennai', 'url': 'https://example.com/job/1', 'description': 'Figma and prototyping. 5 years of design experience.', 'source': 'Test', 'id': '1'}

class JobScraperTests(unittest.TestCase):
    def test_sales_and_product_management_are_not_design_matches(self):
        for title in ['Regional Sales Director', 'Senior Product Manager', 'Senior Frontend Developer', 'Brand Designer', 'Director, People Partners - Product, Design & Engineering', 'Product and Industrial Designer']:
            self.assertIsNone(scraper.assess({**JOB, 'title': title}, PROFILE))

    def test_design_match_contains_evidence_and_experience(self):
        matched = scraper.assess(JOB, PROFILE)
        self.assertEqual(matched['minimumYears'], 5)
        self.assertEqual(matched['matchingSkills'], ['Figma', 'prototyping'])
        self.assertEqual(matched['match']['priority'], 'Review first')

    def test_seniority_and_experience_gaps_lower_priority(self):
        self.assertEqual(scraper.assess({**JOB, 'title': 'Junior UI/UX Designer'}, PROFILE)['match']['priority'], 'Lower priority')
        self.assertEqual(scraper.assess({**JOB, 'description': 'Figma, prototyping, 10 years experience'}, PROFILE)['match']['priority'], 'Lower priority')

    def test_missing_description_and_location_do_not_get_top_priority(self):
        self.assertEqual(scraper.assess({**JOB, 'description': ''}, PROFILE)['match']['priority'], 'Needs details')
        self.assertIsNone(scraper.assess({**JOB, 'location': 'Remote, United States'}, PROFILE))

    def test_jsonld_extracts_evidence_and_rejects_foreign_links(self):
        posting = {'@type': 'JobPosting', 'title': JOB['title'], 'url': 'https://www.naukri.com/job-listings-designer-example-12345678?utm_source=test', 'hiringOrganization': {'name': 'Example'}, 'description': '<p>Figma and prototyping</p>'}
        content = '<html><script type="application/ld+json">' + json.dumps({'@graph': [posting, {**posting, 'url': 'https://evil.example/job-listings-designer-example-12345678'}]}) + '</script></html>'
        jobs, _ = scraper.parse_page(content, 'https://www.naukri.com/design-jobs', 'naukri.com', 'Naukri')
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['description'], 'Figma and prototyping')
        self.assertNotIn('utm_source', jobs[0]['url'])

    def test_linkedin_card_extracts_title_company_and_location(self):
        page = '<li><div class="base-card"><a href="https://www.linkedin.com/jobs/view/product-designer-1234567">View</a><h3 class="base-search-card__title">Product Designer</h3><h4 class="base-search-card__subtitle">Example</h4><span class="job-search-card__location">Chennai</span></div></li>'
        jobs, _ = scraper.parse_page(page, 'https://www.linkedin.com/jobs/search', 'linkedin.com', 'LinkedIn')
        self.assertEqual(jobs[0]['title'], 'Product Designer')
        self.assertEqual(jobs[0]['company'], 'Example')
        self.assertEqual(jobs[0]['location'], 'Chennai')
        self.assertEqual(jobs[0]['description'], '')

    def test_challenges_and_failures_remain_visible(self):
        jobs, status = scraper.parse_page('<html><title>Just a moment</title></html>', 'https://www.naukri.com/design-jobs', 'naukri.com', 'Naukri')
        self.assertEqual(jobs, [])
        self.assertIn('challenge', status)
        with patch.object(scraper, 'fetch', side_effect=scraper.URLError('blocked')):
            report, jobs = scraper.collect(('Test', 'greenhouse', 'Example', 'https://example.com'), PROFILE)
        self.assertEqual(jobs, [])
        self.assertIn('failed', report['status'])

    def test_profile_does_not_control_network_destinations(self):
        sources = list(scraper.sources({**PROFILE, 'role': 'designer&url=http://localhost:27017', 'location': 'Chennai'}))
        for _, _, _, url in sources:
            self.assertEqual(scraper.urlsplit(url).scheme, 'https')
            self.assertNotEqual(scraper.urlsplit(url).hostname, 'localhost')
        self.assertIsNone(scraper.safe_url('javascript:alert(1)'))
        self.assertIsNone(scraper.safe_url('https://user:pass@example.com/job'))

    def test_search_deduplicates_and_prefers_complete_evidence(self):
        basic = scraper.assess({**JOB, 'description': ''}, PROFILE)
        complete = scraper.assess(JOB, PROFILE)
        with patch.object(scraper, 'sources', return_value=[('A', 'page', 'example.com', 'https://example.com/a'), ('B', 'page', 'example.com', 'https://example.com/b')]), patch.object(scraper, 'collect', side_effect=lambda source, _: ({'source': source[0], 'status': 'Available', 'scanned': 1, 'matched': 1}, [basic if source[0] == 'A' else complete])):
            result = scraper.search(PROFILE)
        self.assertEqual(result['totalMatched'], 1)
        self.assertEqual(result['jobs'][0]['description'], JOB['description'])


    def test_chennai_scope_accepts_local_aliases_and_excludes_unverified_locations(self):
        for value in ['Chennai', 'Chennai, Tamil Nadu, India', 'Greater Chennai Area', 'Madras, IN']:
            self.assertTrue(scraper.location_matches(value, 'Chennai, India'))
        for value in ['Remote, India', 'Bengaluru, India', 'New York, USA', 'Location unspecified', 'Chennai, Tennessee, United States']:
            self.assertFalse(scraper.location_matches(value, 'Chennai, India'))

    def test_blank_location_defaults_to_chennai_before_collecting(self):
        observed = []
        with patch.object(scraper, 'sources', side_effect=lambda profile: observed.append(profile['location']) or []):
            scraper.search({**PROFILE, 'location': ''})
        self.assertEqual(observed, ['Chennai, India'])

    def test_uxhack_reads_only_active_public_records_and_never_executes_scripts(self):
        rows = [
            {'id': '1', 'job_designation': 'Senior UX Designer', 'job_status': 1, 'job_location': 'Chennai, India', 'slug': 'senior-ux-designer-1', 'company': {'company_name': 'Example'}},
            {'id': '2', 'job_designation': 'Product Designer', 'job_status': 0, 'job_location': 'Chennai, India', 'slug': 'product-designer-2', 'company': {'company_name': 'Closed Company'}},
        ]
        payload = '1:' + json.dumps({'jobs': rows})
        content = '<html><a href="/company/example/jobs/senior-ux-designer-1">Senior UX Designer</a><a href="/company/closed/jobs/product-designer-2">Product Designer</a><script>self.__next_f.push(' + json.dumps([1, payload]) + ')</script><script>raise_error()</script></html>'
        jobs, status = scraper.parse_uxhack(content, 'https://uxhack.co/jobs/l/chennai')
        self.assertEqual(status, 'Available')
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['location'], 'Chennai, India')
        self.assertEqual(jobs[0]['company'], 'Example')

    def test_chennai_sources_use_local_city_and_country_filters(self):
        sources = list(scraper.sources({**PROFILE, 'location': 'Chennai, India'}))
        self.assertFalse(any(source[1] == 'greenhouse' for source in sources))
        self.assertTrue(any(source[0] == 'UXHack Chennai' for source in sources))
        for _, kind, _, url in sources:
            if kind == 'smart':
                query = scraper.parse_qs(scraper.urlsplit(url).query)
                self.assertEqual(query['city'], ['Chennai'])
                self.assertEqual(query['country'], ['in'])


    def test_selected_portals_use_reviewed_browser_imports_without_external_requests(self):
        for portal in ['linkedin', 'naukri', 'monster', 'foundit']:
            self.assertEqual(list(scraper.sources({**PROFILE, 'portal': portal})), [])
        indeed = list(scraper.sources({**PROFILE, 'portal': 'indeed'}))
        self.assertEqual(len(indeed), 1)
        self.assertEqual(indeed[0][1], 'google')
        with self.assertRaises(ValueError):
            list(scraper.sources({**PROFILE, 'portal': 'http://localhost'}))

    def test_browser_access_failure_is_explicit_and_does_not_fallback(self):
        source = ('Indeed public', 'browser', 'indeed.com', 'https://in.indeed.com/jobs?q=designer')
        with patch.object(scraper, 'fetch_browser', side_effect=scraper.BrowserSourceError('HTTP 403; portal restricted public browser access')), patch.object(scraper, 'fetch') as fetch:
            report, jobs = scraper.collect(source, PROFILE)
        self.assertEqual(jobs, [])
        self.assertIn('HTTP 403', report['status'])
        fetch.assert_not_called()

    def test_posting_urls_keep_identifiers_and_deduplicate_tracking(self):
        self.assertEqual(scraper.posting_link('https://in.indeed.com/rc/clk?jk=abc123&utm_source=test', 'indeed.com', 'https://in.indeed.com/jobs'), 'https://in.indeed.com/viewjob?jk=abc123')
        self.assertEqual(scraper.posting_link('https://www.linkedin.com/jobs/view/senior-designer-1234567?trackingId=test', 'linkedin.com', 'https://www.linkedin.com/jobs/search'), 'https://www.linkedin.com/jobs/view/1234567/')


    def test_google_extracts_only_direct_posting_links_with_per_result_city_evidence(self):
        content = '<html><body><header>Search Chennai jobs</header><div class="g"><a href="/url?q=https%3A%2F%2Fin.indeed.com%2Fviewjob%3Fjk%3Dabc123"><h3>UI/UX Designer - Chennai - Indeed.com</h3></a><div>Example employer seeks Figma skills. Chennai, Tamil Nadu, India.</div></div><div class="g"><a href="https://in.indeed.com/jobs?q=designer"><h3>Designer jobs in Chennai</h3></a><div>Chennai</div></div><div class="g"><a href="https://in.indeed.com/viewjob?jk=xyz789"><h3>UI Designer</h3></a><div>Bengaluru, India</div></div></body></html>'
        jobs, status = scraper.parse_google_results(content, 'https://www.google.com/search?q=Chennai', 'indeed.com', 'Google · Indeed')
        self.assertEqual(status, 'Available')
        self.assertEqual(len(jobs), 1)
        self.assertEqual(jobs[0]['url'], 'https://in.indeed.com/viewjob?jk=abc123')
        self.assertEqual(jobs[0]['description'], '')
        self.assertEqual(jobs[0]['discovery'], 'google')
        self.assertIn('Figma', jobs[0]['searchSnippet'])
        self.assertEqual(scraper.assess(jobs[0], PROFILE)['match']['priority'], 'Needs details')

    def test_google_challenges_do_not_become_empty_vacancy_claims(self):
        jobs, status = scraper.parse_google_results('<html><body>Our systems have detected unusual traffic from your computer network.</body></html>', 'https://www.google.com/search', 'linkedin.com', 'Google · LinkedIn')
        self.assertEqual(jobs, [])
        self.assertIn('challenge', status)

    def test_google_block_stops_additional_queries(self):
        targets = [('Google · LinkedIn', 'google', 'linkedin.com', 'https://www.google.com/search?q=1'), ('Google · Indeed', 'google', 'indeed.com', 'https://www.google.com/search?q=2')]
        with patch.object(scraper, 'sources', return_value=targets), patch.object(scraper, 'collect', return_value=({'source': targets[0][0], 'status': 'Google returned an automated-traffic challenge', 'scanned': 0, 'matched': 0}, [])) as collect:
            result = scraper.search(PROFILE)
        collect.assert_called_once()
        self.assertIn('not attempted', next(source for source in result['sources'] if source['source'] == 'Google · Indeed')['status'])


    def test_default_discovery_skips_google_and_blocked_portal_pages(self):
        targets = list(scraper.sources(PROFILE))
        self.assertTrue(targets)
        self.assertTrue(all(source[1] in ('uxhack', 'smart') for source in targets))
        self.assertFalse(any('google.com' in source[3] for source in targets))
        self.assertEqual(len(targets), 4)


    def test_reviewed_portal_jobs_keep_source_and_use_python_matching(self):
        captured = {**JOB, 'url': 'https://www.linkedin.com/jobs/view/1234567/'}
        with patch.object(scraper, 'fetch') as fetch:
            result = scraper.search({**PROFILE, 'portal': 'linkedin', 'capturedJobs': [captured, {**captured, 'url': 'https://www.naukri.com/job-listings-designer-company-12345678'}]})
        fetch.assert_not_called()
        self.assertEqual(len(result['jobs']), 1)
        self.assertEqual(result['jobs'][0]['source'], 'LinkedIn · your browser')
        self.assertEqual(result['jobs'][0]['discovery'], 'browser')
        self.assertEqual(result['jobs'][0]['match']['priority'], 'Review first')

    def test_portal_import_does_not_admit_foreign_or_spoofed_links(self):
        rows = [{**JOB, 'url': 'https://evil-linkedin.com/jobs/view/1234567/'}, {**JOB, 'url': 'https://www.linkedin.com/jobs/view/1234567/', 'location': 'Remote, United States'}]
        result = scraper.search({**PROFILE, 'portal': 'linkedin', 'capturedJobs': rows})
        self.assertEqual(result['jobs'], [])

    def test_monster_and_foundit_imports_are_not_relabelled(self):
        rows = [{**JOB, 'url': 'https://www.monster.com/job-openings/designer-example-123'}, {**JOB, 'url': 'https://www.foundit.in/job/designer-example-123'}]
        monster = scraper.search({**PROFILE, 'portal': 'monster', 'capturedJobs': rows})
        foundit = scraper.search({**PROFILE, 'portal': 'foundit', 'capturedJobs': rows})
        self.assertEqual(monster['jobs'][0]['source'], 'Monster Jobs · your browser')
        self.assertEqual(foundit['jobs'][0]['source'], 'Foundit · your browser')

if __name__ == '__main__':
    unittest.main()

class ExperienceParsingTests(unittest.TestCase):
    def test_decimal_years_are_not_truncated_to_last_digit(self):
        result = scraper.assess({**JOB, 'description': 'Minimum 2.8 years of design experience. Figma and prototyping.'}, PROFILE)
        self.assertEqual(result['minimumYears'], 2.8)

    def test_experience_label_is_read(self):
        result = scraper.assess({**JOB, 'description': 'Experience: 3+ Years. Figma and prototyping.'}, PROFILE)
        self.assertEqual(result['minimumYears'], 3)

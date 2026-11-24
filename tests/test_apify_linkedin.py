import sys
import unittest
from unittest.mock import patch
from scripts.apify_linkedin import load_rows, normalize
sys.path.insert(0, 'scripts')
from job_scraper import job_record, posting_link

class ApifyLinkedinTests(unittest.TestCase):
    def test_disabled_never_requests_network(self):
        with patch.dict('os.environ', {}, clear=True), patch('scripts.apify_linkedin.urlopen') as request:
            self.assertEqual(load_rows()[0], [])
            request.assert_not_called()

    def test_missing_budget_never_requests_network(self):
        with patch.dict('os.environ', {'APIFY_LINKEDIN_ENABLED': 'true', 'APIFY_API_TOKEN': 'test'}, clear=True), patch('scripts.apify_linkedin.urlopen') as request:
            self.assertIn('budget', load_rows()[1])
            request.assert_not_called()

    def test_location_and_portal_are_verified(self):
        row = {'title': 'Senior UX Designer', 'organization': 'Example', 'url': 'https://www.linkedin.com/jobs/view/123456/', 'description_text': 'Figma', 'locations_derived': [{'city': 'Chennai', 'country': 'India'}]}
        variants = [row, {**row, 'url': 'https://linkedin.com.evil.example/jobs/view/123456/'}, {**row, 'locations_derived': [{'city': 'London', 'country': 'United Kingdom'}]}, {**row, 'locations_derived': []}]
        self.assertEqual(len(normalize(variants, job_record, posting_link)), 1)
        self.assertEqual(len(normalize([{**row, 'locations_derived': ['Chennai, Tamil Nadu, India']}], job_record, posting_link)), 1)

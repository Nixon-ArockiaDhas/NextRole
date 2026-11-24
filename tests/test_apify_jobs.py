import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
from scripts import apify_jobs
from scripts.job_scraper import job_record, posting_link

class AutomaticJobsTests(unittest.TestCase):
    def test_real_portal_and_chennai_required(self):
        for portal,url in [('linkedin','https://www.linkedin.com/jobs/view/123456/'),('naukri','https://www.naukri.com/job-listings-ux-designer-example-123456789012'),('indeed','https://in.indeed.com/viewjob?jk=abc123')]:
            row={'title':'Senior UX Designer','organization':'Example','companyName':'Example','url':url,'location':'Chennai, Tamil Nadu','locations_derived':['Chennai, Tamil Nadu, India']}
            self.assertEqual(len(apify_jobs.normalize(portal,[row],job_record,posting_link)),1)
            self.assertEqual(apify_jobs.normalize(portal,[{**row,'url':'https://evil.example/job/1'}],job_record,posting_link),[])
            self.assertEqual(apify_jobs.normalize(portal,[{**row,'location':'Bengaluru','locations_derived':['London, England, United Kingdom']}],job_record,posting_link),[])

    def test_only_one_paid_start_and_pending_is_polled(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(apify_jobs,'ROOT',Path(folder)), patch.dict('os.environ',{'APIFY_JOBS_ENABLED':'true','APIFY_API_TOKEN':'test','APIFY_JOBS_MAX_CHARGE_USD':'0.10'}), patch.object(apify_jobs,'api') as api:
            api.return_value={'data':{'id':'run1','status':'RUNNING'}}
            apify_jobs.load_rows('linkedin');apify_jobs.load_rows('linkedin')
            self.assertEqual(api.call_count,2)
            self.assertIsNotNone(api.call_args_list[0].args[2])
            self.assertEqual(api.call_args_list[1].args[0],'actor-runs/run1')

    def test_disabled_never_calls_provider(self):
        with patch.dict('os.environ',{},clear=True),patch.object(apify_jobs,'api') as api:
            apify_jobs.load_rows('indeed');api.assert_not_called()

class SearchInputTests(unittest.TestCase):
    def test_title_and_city_change_inputs_and_cache(self):
        profile = {'role': 'Frontend Developer', 'location': 'Bengaluru, India'}
        for portal in apify_jobs.ACTORS:
            body,key=apify_jobs.search_input(portal,profile)
            self.assertNotEqual(key,portal)
            self.assertNotIn('183',body.get('cities',[]))
            self.assertIn('bengaluru',str(body).lower())
        linkedin,_=apify_jobs.search_input('linkedin',profile)
        self.assertEqual(linkedin['titleSearch'],['Frontend Developer'])

    def test_other_city_results_are_matched_to_requested_city(self):
        row={'title':'Senior UX Designer','url':'https://www.linkedin.com/jobs/view/123456/','locations_derived':['Bengaluru, Karnataka, India']}
        self.assertEqual(apify_jobs.normalize('linkedin',[row],job_record,posting_link),[])
        self.assertEqual(len(apify_jobs.normalize('linkedin',[row],job_record,posting_link,'Bengaluru, India')),1)

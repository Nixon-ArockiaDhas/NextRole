import json
import tempfile
from pathlib import Path
import unittest
from unittest.mock import patch
from agent import worker

PROFILE = {'role': 'Senior UI/UX Designer', 'skills': 'Figma, prototyping', 'years': 6}
JOB = {'id': 'test', 'title': 'Senior UX Designer', 'company': 'Example', 'location': 'Chennai, India', 'url': 'https://www.linkedin.com/jobs/view/123456/', 'description': 'Figma and prototyping. 5 years of design experience.', 'source': 'Test'}

class JobAgentTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.root = patch.object(worker, 'DATA', Path(self.folder.name)); self.root.start()
        self.db = worker.connect()
        worker.dispatch(self.db, {'action': 'profile', 'profile': PROFILE})
    def tearDown(self):
        self.db.close(); self.root.stop(); self.folder.cleanup()
    def search(self):
        with patch.object(worker.job_scraper, 'search', return_value={'jobs':[JOB], 'sources':[]}):
            return worker.dispatch(self.db, {'action':'search'})
    def test_search_preserves_status_and_removal(self):
        identity = self.search()['jobs'][0]['id']
        worker.dispatch(self.db, {'action':'status','id':identity,'status':'Applied'})
        self.assertEqual(self.search()['jobs'][0]['status'], 'Applied')
        worker.dispatch(self.db, {'action':'status','id':identity,'status':'Not interested'})
        self.assertEqual(self.search()['jobs'], [])
        self.assertEqual(len(worker.dispatch(self.db, {'action':'history','id':identity})['events']), 2)
    def test_interview_requires_round_and_search_deduplicates(self):
        identity = self.search()['jobs'][0]['id']
        self.assertEqual(self.search()['added'], 0)
        with self.assertRaises(ValueError):
            worker.dispatch(self.db, {'action':'status','id':identity,'status':'In interview'})
        worker.dispatch(self.db, {'action':'status','id':identity,'status':'In interview','interviewLevel':'Round 2'})
        self.assertEqual(worker.list_jobs(self.db)[0]['interviewLevel'], 'Round 2')
    def test_unqualified_or_foreign_jobs_are_not_added(self):
        with patch.object(worker.job_scraper, 'search', return_value={'jobs':[{**JOB,'location':'London, United Kingdom'}, {**JOB,'description':'Figma, prototyping, 10 years of design experience.'}], 'sources':[]}):
            self.assertEqual(worker.dispatch(self.db, {'action':'search'})['jobs'], [])

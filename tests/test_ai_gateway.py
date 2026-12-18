import importlib.util
import pathlib
import unittest
import time

path = pathlib.Path(__file__).resolve().parents[1] / 'deploy/job-ai-engine/gateway.py'
spec = importlib.util.spec_from_file_location('gateway', path)
gateway = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gateway)

class GatewayTests(unittest.TestCase):
    def test_old_inference_results_expire_without_removing_active_results(self):
        saved = dict(gateway.JOBS)
        try:
            gateway.JOBS.clear()
            gateway.JOBS['expired'] = {'created': time.monotonic()-901, 'state':'completed'}
            gateway.JOBS['active'] = {'created': time.monotonic(), 'state':'processing'}
            with gateway.JOBS_LOCK:
                gateway.prune_jobs()
            self.assertNotIn('expired', gateway.JOBS)
            self.assertIn('active', gateway.JOBS)
        finally:
            gateway.JOBS.clear()
            gateway.JOBS.update(saved)

    def test_bounds_and_management_rejection(self):
        with self.assertRaises(ValueError):
            gateway.prepare('/api/pull', {'model':gateway.CHAT_MODEL})
        with self.assertRaises(ValueError):
            gateway.prepare('/api/chat', {'model':'unknown', 'messages':[]})
        with self.assertRaises(ValueError):
            gateway.prepare('/api/embed', {'model':gateway.EMBED_MODEL, 'input':['x']*25})

    def test_forces_sequential_model_unloading_and_bounded_generation(self):
        request = gateway.prepare('/api/chat', {'model':gateway.CHAT_MODEL,
            'messages':[{'role':'user','content':'synthetic test'}],
            'keep_alive':'forever', 'options':{'num_predict':999999}})
        self.assertEqual(request['keep_alive'],0)
        self.assertEqual(request['options']['num_predict'],3000)
        self.assertFalse(request['stream'])

    def test_embedding_model_and_input_limits(self):
        request = gateway.prepare('/api/embed', {'model':gateway.EMBED_MODEL, 'input':['test']})
        self.assertEqual(request['keep_alive'],0)
        with self.assertRaises(ValueError):
            gateway.prepare('/api/embed', {'model':gateway.EMBED_MODEL, 'input':['x'*6001]})

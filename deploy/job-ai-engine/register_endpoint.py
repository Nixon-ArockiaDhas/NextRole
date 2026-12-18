"""Run on the remote Studio to keep a temporary tunnel registered with NextRole."""
import json
import os
import subprocess
import re
import time
from urllib.request import Request,urlopen

base=os.environ['NEXTROLE_APP_URL'].rstrip('/')
key=os.environ['AI_ENGINE_TOKEN']

while True:
    try:
        logs=subprocess.run(['docker','logs','nextrole-tunnel'],capture_output=True,text=True,timeout=15,check=True)
        matches=re.findall(r'https://[a-z0-9-]+\.trycloudflare\.com',logs.stdout+logs.stderr)
        if matches:
            request=Request(base+'/api/ai/register',data=json.dumps({'origin':matches[-1]}).encode(),
              headers={'Content-Type':'application/json','X-Engine-Key':key})
            with urlopen(request,timeout=20) as response:
                print('Endpoint registration',response.status,flush=True)
    except Exception as error:
        print('Registration pending',type(error).__name__,flush=True)
    time.sleep(120)

"""Guard the production migration-to-deployment trigger contract."""

from pathlib import Path
import os
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[3]


class MigrationTriggerWorkflowTests(unittest.TestCase):
    def test_migrations_run_for_relevant_pushes_to_main(self):
        workflow = (ROOT / '.github/workflows/production-migrations.yml').read_text()
        self.assertIn('  push:\n    branches: [main]\n', workflow)
        self.assertNotIn('pull_request_target:', workflow)
        self.assertIn("      - '.github/workflows/production-migrations.yml'", workflow)
        self.assertIn('PUSH_BEFORE: ${{ github.event.before }}', workflow)
        self.assertIn('python3 .github/scripts/check-pending-deployment.py', workflow)
        self.assertIn('ref: ${{ github.sha }}', workflow)
        self.assertIn('fetch-depth: 0', workflow)

    def test_deployment_requires_successful_main_push_migration(self):
        workflow = (ROOT / '.github/workflows/production-deploy.yml').read_text()
        self.assertIn("github.event.workflow_run.event == 'push'", workflow)
        self.assertIn("github.event.workflow_run.head_branch == 'main'", workflow)
        self.assertIn("github.event.workflow_run.conclusion == 'success'", workflow)
        self.assertIn('select(.name == "migrate" and .conclusion == "success")', workflow)
        self.assertIn('python3 .github/scripts/check-production-migrations.py --require-current', workflow)

    def test_push_change_detection_uses_all_pushed_commits_and_fails_closed(self):
        workflow = (ROOT / '.github/workflows/production-migrations.yml').read_text()
        section = workflow.split('      - name: Check for backend changes\n', 1)[1]
        body = section.split('        run: |\n', 1)[1].split('\n\n  backend-deployment-eligible:', 1)[0]
        script = '\n'.join(line[10:] for line in body.splitlines())
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            def git(*args):
                return subprocess.run(['git', *args], cwd=root, check=True, capture_output=True, text=True).stdout.strip()
            git('init', '-q')
            git('config', 'user.email', 'test@example.invalid')
            git('config', 'user.name', 'Test')
            (root / '.github/scripts').mkdir(parents=True)
            shutil.copy(ROOT / '.github/scripts/check-pending-deployment.py', root / '.github/scripts')
            (root / 'backend').mkdir()
            (root / 'backend/app.py').write_text('initial')
            git('add', '.')
            git('commit', '-qm', 'base')
            before = git('rev-parse', 'HEAD')
            (root / 'backend/app.py').write_text('changed')
            git('commit', '-qam', 'backend change')
            (root / 'frontend/supabase/migrations').mkdir(parents=True)
            (root / 'frontend/supabase/migrations/change.sql').write_text('SELECT 1;')
            git('add', '.')
            git('commit', '-qm', 'migration')
            after = git('rev-parse', 'HEAD')
            output = root / 'output'
            def run(base):
                output.write_text('')
                env = {**os.environ, 'PUSH_BEFORE': base, 'GITHUB_SHA': after, 'GITHUB_OUTPUT': str(output)}
                return subprocess.run(['bash', '-euo', 'pipefail', '-c', script], cwd=root, env=env, capture_output=True, text=True)
            self.assertEqual(run(before).returncode, 0)
            self.assertEqual(output.read_text().strip(), 'backend=true')
            migration_only = git('rev-parse', 'HEAD^')
            self.assertEqual(run(migration_only).returncode, 0)
            self.assertEqual(output.read_text().strip(), 'backend=false')
            self.assertEqual(run('0' * 40).returncode, 0)
            self.assertEqual(output.read_text().strip(), 'backend=true')
            self.assertNotEqual(run('a' * 40).returncode, 0)
            self.assertNotEqual(run('invalid').returncode, 0)

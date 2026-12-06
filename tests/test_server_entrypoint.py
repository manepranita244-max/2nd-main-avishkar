import importlib.util
import pathlib
import unittest


ROOT = pathlib.Path(__file__).resolve().parents[1]
SERVER_FILE = ROOT / "server.py"


class ServerEntrypointTests(unittest.TestCase):
    def test_root_server_module_exists(self):
        self.assertTrue(SERVER_FILE.exists(), "Expected a root-level server launcher to exist")

        spec = importlib.util.spec_from_file_location("root_server", SERVER_FILE)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)

        self.assertTrue(hasattr(module, "app"), "Launcher should expose the FastAPI app")


if __name__ == "__main__":
    unittest.main()

import { useEffect } from 'react';
import { useDocStore } from './store/documentStore';
import { UploadScreen } from './components/UploadScreen';
import { EditorShell } from './components/EditorShell';
import { PdfDocProvider } from './lib/PdfDocContext';
import { Toaster } from './components/Toaster';

function App() {
  const fileName = useDocStore((s) => s.fileName);
  const theme = useDocStore((s) => s.theme);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  return (
    <PdfDocProvider>
      {fileName ? <EditorShell /> : <UploadScreen />}
      <Toaster />
    </PdfDocProvider>
  );
}

export default App;

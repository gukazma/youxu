import { tr } from '../../shared/i18n.ts';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { BootCtx, useApi, useCan, type Boot, type Me } from './lib.ts';
import { Lightbox } from './media.tsx';
import { Preview } from './preview.tsx';
import { Loading, Page, Toasts } from './ui.tsx';
import { Layout } from './Layout.tsx';
import { ForcePassword, Login, Setup } from './pages/Login.tsx';
import { Home } from './pages/Home.tsx';
import { NewRequest, RequestPage, Requests } from './pages/Requests.tsx';
import { Queue } from './pages/Queue.tsx';
import { TaskPage } from './pages/TaskPage.tsx';
import { ProjectPage, Projects } from './pages/Projects.tsx';
import { DocPage, Kb } from './pages/Kb.tsx';
import { ArchivePage, Archives } from './pages/Archive.tsx';
import { AskAi } from './pages/AskAi.tsx';
import { Explore, ExplorePage } from './pages/Explore.tsx';
import { Chat } from './pages/Chat.tsx';
import { Assist, Client } from './pages/Assist.tsx';
import { LessonPage } from './pages/Lessons.tsx';
import { MePage } from './pages/MePage.tsx';
import { Admin } from './pages/Admin.tsx';
import { Versions } from './pages/Versions.tsx';

function App() {
  const q = useApi<Boot>('/boot', 60_000);
  if (!q.data) return <Loading q={q} />;
  const b = q.data;
  if (b.needs_setup) return <Setup />;
  if (!b.me) return <Login team={b.team} demo={b.demo} />;
  if (b.me.must_change) return <ForcePassword name={b.me.name} username={b.me.username} />;
  return <BootCtx.Provider value={b as Boot & { me: Me }}><Shell /></BootCtx.Provider>;
}
function Shell() {
  const can = useCan();
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/requests" element={<Requests />} />
        <Route path="/new" element={<NewRequest />} />
        <Route path="/request/:id" element={<RequestPage />} />
        <Route path="/queue" element={<Queue />} />
        <Route path="/task/:id" element={<TaskPage />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/project/:id" element={<ProjectPage />} />
        <Route path="/kb" element={<Kb />} />
        <Route path="/doc/:id" element={<DocPage />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/explore/:id" element={<ExplorePage />} />
        <Route path="/versions" element={<Versions />} />
        <Route path="/ask" element={<AskAi />} />
        <Route path="/lesson/:id" element={<LessonPage />} />
        <Route path="/archive" element={<Archives />} />
        <Route path="/archive/:id" element={<ArchivePage />} />
        <Route path="/chat" element={<Chat />} />
        <Route path="/chat/:id" element={<Chat />} />
        <Route path="/assist" element={<Assist />} />
        <Route path="/client" element={<Client />} />
        <Route path="/me" element={<MePage />} />
        <Route path="/admin" element={can('admin') ? <Admin /> : <Navigate to="/" replace />} />
        <Route path="*" element={<Page title={tr('没有这个页面')}><Link className="link" to="/">{tr('回到工作台')}</Link></Page>} />
      </Routes>
    </Layout>
  );
}
// 文件拖到输入框外面时，别让浏览器离开当前页去打开它。
for (const t of ['dragover', 'drop'] as const) addEventListener(t, (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
export const Main = () => <><BrowserRouter><App /></BrowserRouter><Lightbox /><Preview /><Toasts /></>;

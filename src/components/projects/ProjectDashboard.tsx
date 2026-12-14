'use client';

import { useState, useEffect } from 'react';
import { createClient } from '@/lib/auth/client';

interface Project {
  id: string;
  name: string;
  description: string | null;
  location: string | null;
  tags: string[];
  is_public: boolean;
  created_at: string;
  updated_at: string;
  owner_id: string;
}

interface SimulationJob {
  id: string;
  project_id: string;
  status: string;
  created_at: string;
  completed_at: string | null;
}

export function ProjectList() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const supabase = createClient();

  const loadProjects = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    const response = await fetch('/api/projects/list', {
      headers: { 'Authorization': `Bearer ${session.access_token}` },
    });
    const data = await response.json();
    if (data.projects) setProjects(data.projects);
    setLoading(false);
  };

  useEffect(() => {
    loadProjects();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch('/api/projects/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session?.access_token}`,
      },
      body: JSON.stringify({ name, description }),
    });

    const data = await response.json();
    if (data.project) {
      setProjects([data.project, ...projects]);
      setName('');
      setDescription('');
      setCreating(false);
    }
  };

  const handleDelete = async (projectId: string) => {
    if (!confirm('Delete this project? This cannot be undone.')) return;

    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch(`/api/projects/${projectId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${session?.access_token}` },
    });

    if (response.ok) {
      setProjects(projects.filter(p => p.id !== projectId));
    }
  };

  if (loading) return <div className="text-center py-8">Loading projects...</div>;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold">Projects</h2>
        <button
          onClick={() => setCreating(true)}
          className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700"
        >
          New Project
        </button>
      </div>

      {creating && (
        <form onSubmit={(e) => { e.preventDefault(); handleCreate(e); }} className="p-4 border rounded-lg bg-gray-50 space-y-4">
          <div>
            <label className="block text-sm font-medium">Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name"
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium">Description</label>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Project description"
              rows={3}
              className="mt-1 block w-full rounded-md border-gray-300 shadow-sm focus:border-blue-500 focus:ring-blue-500"
            />
          </div>
          <div className="flex gap-2">
            <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">Create</button>
            <button type="button" onClick={() => { setCreating(false); setName(''); setDescription(''); }} className="px-4 py-2 border rounded hover:bg-gray-100">Cancel</button>
          </div>
        </form>
      )}

      {projects.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          <p className="text-lg mb-2">No projects yet</p>
          <button onClick={() => setCreating(true)} className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">
            Create your first project
          </button>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {projects.map(project => (
            <div key={project.id} className="border rounded-lg p-4 hover:shadow-md transition-shadow">
              <div className="flex justify-between items-start mb-2">
                <h3 className="font-semibold text-lg">{project.name}</h3>
                <span className={`px-2 py-0.5 text-xs rounded ${project.is_public ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'}`}>
                  {project.is_public ? 'Public' : 'Private'}
                </span>
              </div>
              {project.description && <p className="text-gray-600 text-sm mb-3 line-clamp-2">{project.description}</p>}
              {project.location && <p className="text-sm text-gray-500 mb-2">📍 {project.location}</p>}
              {project.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 mb-3">
                  {project.tags.map(tag => (
                    <span key={tag} className="px-2 py-0.5 text-xs bg-blue-100 text-blue-800 rounded">{tag}</span>
                  ))}
                </div>
              )}
              <div className="flex gap-2 pt-2 border-t">
                <a href={`/projects/${project.id}`} className="flex-1 px-3 py-1 bg-blue-600 text-white rounded text-center hover:bg-blue-700">Open</a>
                <button
                  onClick={() => handleDelete(project.id)}
                  className="px-3 py-1 border border-red-600 text-red-600 rounded hover:bg-red-50"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProjectDetail({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<any>(null);
  const [jobs, setJobs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'overview' | 'simulations' | 'scenarios' | 'team' | 'settings'>('overview');
  const supabase = createClient();

  const loadData = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    const [projectRes, jobsRes] = await Promise.all([
      fetch(`/api/projects/${projectId}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
      }),
      fetch(`/api/simulations/list?projectId=${projectId}`, {
        headers: { 'Authorization': `Bearer ${session.access_token}` },
      }),
    ]);

    const projectData = await projectRes.json();
    const jobsData = await jobsRes.json();

    if (projectData.project) setProject(projectData.project);
    if (jobsData.jobs) setJobs(jobsData.jobs);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, [projectId]);

  if (loading) return <div className="text-center py-8">Loading...</div>;
  if (!project) return <div className="text-center py-8">Project not found</div>;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{project.name}</h1>
          <div className="flex items-center gap-4 mt-2 text-gray-600">
            {project.location && <span>📍 {project.location}</span>}
            <span className={`px-2 py-0.5 text-xs rounded ${project.is_public ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'}`}>
              {project.is_public ? 'Public' : 'Private'}
            </span>
            {project.tags.length > 0 && (
              <div className="flex gap-1">
                {project.tags.map(tag => (
                  <span key={tag} className="px-2 py-0.5 text-xs bg-blue-100 text-blue-800 rounded">{tag}</span>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <button className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">Run Simulation</button>
          <button className="px-4 py-2 border rounded hover:bg-gray-100">Export</button>
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b">
        <nav className="flex gap-4" aria-label="Tabs">
          {['overview', 'simulations', 'scenarios', 'team', 'settings'].map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab as any)}
              className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                activeTab === tab
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              {tab.charAt(0).toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {project.description && (
            <div className="prose max-w-none">
              <h2 className="text-xl font-semibold mb-2">Description</h2>
              <p>{project.description}</p>
            </div>
          )}
          {project.location && (
            <div>
              <h2 className="text-xl font-semibold mb-2">Location</h2>
              <p>{project.location}</p>
            </div>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <h3 className="font-semibold mb-2">Tags</h3>
              <div className="flex flex-wrap gap-1">
                {project.tags.map(tag => (
                  <span key={tag} className="px-2 py-0.5 text-sm bg-blue-100 text-blue-800 rounded">{tag}</span>
                ))}
              </div>
            </div>
            <div>
              <h3 className="font-semibold mb-2">Stats</h3>
              <dl className="space-y-1 text-sm">
                <dt className="text-gray-500">Created</dt>
                <dd>{new Date(project.created_at).toLocaleDateString()}</dd>
                <dt className="text-gray-500">Last Updated</dt>
                <dd>{new Date(project.updated_at).toLocaleDateString()}</dd>
                <dt className="text-gray-500">Simulations Run</dt>
                <dd>{jobs.filter((j: any) => j.status === 'completed').length}</dd>
              </dl>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'simulations' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <h2 className="text-xl font-semibold">Simulations</h2>
            <a href={`/projects/${project.id}/simulations/new`} className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700">
              New Simulation
            </a>
          </div>
          {jobs.length === 0 ? (
            <p className="text-gray-500 text-center py-8">No simulations yet</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b">
                    <th className="pb-2">Scenario</th>
                    <th className="pb-2">Status</th>
                    <th className="pb-2">Created</th>
                    <th className="pb-2">Completed</th>
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map((job: any) => (
                    <tr key={job.id} className="border-b">
                      <td className="py-2">{job.scenario_id}</td>
                      <td className="py-2">
                        <span className={`px-2 py-0.5 text-xs rounded ${
                          job.status === 'completed' ? 'bg-green-100 text-green-800' :
                          job.status === 'running' ? 'bg-blue-100 text-blue-800' :
                          job.status === 'failed' ? 'bg-red-100 text-red-800' :
                          'bg-gray-100 text-gray-800'
                        }`}>
                          {job.status}
                        </span>
                      </td>
                      <td className="py-2">{new Date(job.created_at).toLocaleString()}</td>
                      <td className="py-2">{job.completed_at ? new Date(job.completed_at).toLocaleString() : '-'}</td>
                      <td className="py-2">
                        <a href={`/simulations/${job.id}`} className="text-blue-600 hover:underline">View</a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="space-y-6 max-w-2xl">
          <h2 className="text-xl font-semibold">Project Settings</h2>
          <div className="space-y-4">
            <div className="p-4 border rounded">
              <h3 className="font-semibold mb-2">Danger Zone</h3>
              <p className="text-sm text-gray-600 mb-4">Once deleted, this project and all its data cannot be recovered.</p>
              <button className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700">
                Delete Project
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function SimulationDetail({ jobId }: { jobId: string }) {
  const [job, setJob] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const supabase = createClient();

  const loadJob = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    const response = await fetch(`/api/simulations/results/${jobId}`, {
      headers: { 'Authorization': `Bearer ${session.access_token}` },
    });
    const data = await response.json();
    if (data.result) setJob(data.result);
    setLoading(false);
  };

  useEffect(() => {
    loadJob();
  }, [jobId]);

  if (loading) return <div className="text-center py-8">Loading...</div>;
  if (!job) return <div className="text-center py-8">Results not available</div>;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold">Simulation Results</h1>
        <span className="px-3 py-1 bg-green-100 text-green-800 rounded">Completed</span>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="p-4 border rounded">
          <h3 className="font-semibold mb-2">Summary</h3>
          <dl className="space-y-2">
            <dt className="text-gray-500">Max Stress</dt>
            <dd className="font-mono text-lg">{job.max_stress || 'N/A'} MPa</dd>
            <dt className="text-gray-500">Max Displacement</dt>
            <dd className="font-mono text-lg">{job.max_displacement || 'N/A'} mm</dd>
            <dt className="text-gray-500">Safety Factor</dt>
            <dd className="font-mono text-lg">{job.safety_factor || 'N/A'}</dd>
          </dl>
        </div>
        <div className="p-4 border rounded">
          <h3 className="font-semibold mb-2">Pass/Fail</h3>
          <div className={`p-4 rounded text-center text-2xl font-bold ${
            job.passed ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'
          }`}>
            {job.passed ? 'PASSED' : 'FAILED'}
          </div>
        </div>
      </div>

      <div className="p-4 border rounded">
        <h3 className="font-semibold mb-4">Stress Distribution</h3>
        <div className="aspect-square bg-gray-100 rounded flex items-center justify-center">
          <span className="text-gray-400">[Stress Heatmap Visualization]</span>
        </div>
      </div>

      <div className="p-4 border rounded">
        <h3 className="font-semibold mb-4">Displacement Field</h3>
        <div className="aspect-square bg-gray-100 rounded flex items-center justify-center">
          <span className="text-gray-400">[Displacement Visualization]</span>
        </div>
      </div>
    </div>
  );
}
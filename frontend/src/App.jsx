
import React, {useEffect, useState} from 'react';
import {api} from './api';
import {
  LayoutDashboard, Sparkles, Mail, CalendarDays, CheckSquare,
  Bell, Settings, LogOut, Menu, X, Plus, Trash2, Check,
  Copy, Clock, UserRound, RefreshCw, Send, CreditCard,
  Crown, Zap, CheckCircle2, ShieldCheck
} from 'lucide-react';

const nav = [
  ['dashboard','Dashboard',LayoutDashboard],
  ['assistant','AI Assistant',Sparkles],
  ['emails','Emails',Mail],
  ['meetings','Meetings',CalendarDays],
  ['tasks','Tasks',CheckSquare],
  ['subscription','Subscription',CreditCard],
  ['notifications','Notifications',Bell],
  ['settings','Settings',Settings]
];

const today = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes()-d.getTimezoneOffset());
  return d.toISOString().slice(0,16);
};

const formatPrice = price => Number(price||0).toLocaleString('en-PK');

export default function App(){
  const [user,setUser]=useState(null);
  const [page,setPage]=useState('dashboard');
  const [authMode,setAuthMode]=useState('login');
  const [form,setForm]=useState({username:'',email:'',password:''});
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [data,setData]=useState({});
  const [sidebar,setSidebar]=useState(false);
  const [sidebarCollapsed,setSidebarCollapsed]=useState(false);
  const [toast,setToast]=useState('');
  const [aiPrompt,setAiPrompt]=useState('');
  const [aiType,setAiType]=useState('General office assistance');
  const [answer,setAnswer]=useState('');
  const [task,setTask]=useState({title:'',description:'',priority:'Medium',due_date:''});
  const [meeting,setMeeting]=useState({title:'',description:'',starts_at:today(),participants:''});
  const [draft,setDraft]=useState({recipient:'',subject:'',body:''});
  const [profileName,setProfileName]=useState('');
  const [replyDrafts,setReplyDrafts]=useState({});
  const [replyLoadingId,setReplyLoadingId]=useState(null);
  const [sendLoadingId,setSendLoadingId]=useState(null);
  const [disconnectLoading,setDisconnectLoading]=useState(false);

  const [subscription,setSubscription]=useState(null);
  const [plans,setPlans]=useState({});
  const [billingCycle,setBillingCycle]=useState('monthly');
  const [upgradeLoading,setUpgradeLoading]=useState('');

  const notify=(s)=>{
    setToast(s);
    setTimeout(()=>setToast(''),3000);
  };

  async function loadSubscription(){
    try{
      const [current,availablePlans]=await Promise.all([
        api('/api/subscription/me'),
        api('/api/subscription/plans')
      ]);

      setSubscription(current);
      setPlans(availablePlans);
    }catch(e){
      console.log('Subscription:',e.message);
    }
  }

  async function loadUser(){
    try{
      const u=await api('/api/auth/me');
      setUser(u);
      setProfileName(u.username);
      await Promise.all([
        loadPage('dashboard'),
        loadSubscription()
      ]);
    }catch{
      localStorage.removeItem('aow_token');
      setUser(null);
    }
  }

  useEffect(()=>{
    if(localStorage.getItem('aow_token')) loadUser();
  },[]);

  async function loadPage(p){
    setPage(p);
    setSidebar(false);

    try{
      if(p==='dashboard'){
        const dashboard=await api('/api/dashboard');
        let recentEmails=[];
        let gmailStatus={connected:false};

        try{
          gmailStatus=await api('/auth/google/status');

          if(gmailStatus.connected){
            const inbox=await api('/auth/google/inbox?max_results=5');
            recentEmails=inbox.emails||[];
          }
        }catch(e){
          console.log('Dashboard Gmail:',e.message);
        }

        setData({
          ...dashboard,
          recentEmails,
          gmailStatus
        });

        await loadSubscription();
      }

      if(p==='tasks'){
        setData({tasks:await api('/api/tasks')});
        await loadSubscription();
      }

      if(p==='meetings'){
        setData({meetings:await api('/api/meetings')});
      }

      if(p==='emails'){
        const [drafts,gmailStatus]=await Promise.all([
          api('/api/emails/drafts'),
          api('/auth/google/status')
        ]);

        let inbox={emails:[],total:0};

        if(gmailStatus.connected){
          try{
            inbox=await api('/auth/google/inbox?max_results=10');
          }catch(e){
            notify('Inbox could not load: '+e.message);
          }
        }

        setData({drafts,gmailStatus,inbox});
      }

      if(p==='notifications'){
        setData({notifications:await api('/api/notifications')});
      }

      if(p==='subscription'){
        await loadSubscription();
      }

    }catch(e){
      notify(e.message);
    }
  }

  async function refreshDashboardStats(){
    try{
      const dashboard=await api('/api/dashboard');

      setData(prev=>({
        ...prev,
        ...dashboard
      }));

      await loadSubscription();
    }catch(e){
      console.log('Dashboard stats:',e.message);
    }
  }

  async function authenticate(e){
    e.preventDefault();
    setBusy(true);
    setError('');

    try{
      const path=authMode==='signup'
        ?'/api/auth/register'
        :'/api/auth/login';

      const payload=authMode==='signup'
        ?form
        :{email:form.email,password:form.password};

      const result=await api(path,{
        method:'POST',
        body:JSON.stringify(payload)
      });

      localStorage.setItem('aow_token',result.access_token);
      setUser(result.user);
      setProfileName(result.user.username);

      await Promise.all([
        loadPage('dashboard'),
        loadSubscription()
      ]);
    }catch(e){
      setError(e.message);
    }finally{
      setBusy(false);
    }
  }

  function logout(){
    localStorage.removeItem('aow_token');
    setUser(null);
    setPage('dashboard');
    setForm({username:'',email:'',password:''});
    setReplyDrafts({});
    setSubscription(null);
    setPlans({});
  }

  async function createTask(e){
    e.preventDefault();

    try{
      await api('/api/tasks',{
        method:'POST',
        body:JSON.stringify({
          ...task,
          due_date:task.due_date||null
        })
      });

      setTask({
        title:'',
        description:'',
        priority:'Medium',
        due_date:''
      });

      await loadPage('tasks');
      await refreshDashboardStats();

      notify('Task created successfully');
    }catch(e){
      notify(e.message);
    }
  }

  async function toggleTask(t){
    try{
      await api(`/api/tasks/${t.id}`,{
        method:'PATCH',
        body:JSON.stringify({completed:!t.completed})
      });

      await loadPage(page);
      await refreshDashboardStats();
    }catch(e){
      notify(e.message);
    }
  }

  async function deleteTask(id){
    try{
      await api(`/api/tasks/${id}`,{
        method:'DELETE'
      });

      await loadPage('tasks');
      await refreshDashboardStats();

      notify('Task deleted');
    }catch(e){
      notify(e.message);
    }
  }

  async function createMeeting(e){
    e.preventDefault();

    try{
      await api('/api/meetings',{
        method:'POST',
        body:JSON.stringify({
          ...meeting,
          starts_at:new Date(meeting.starts_at).toISOString()
        })
      });

      setMeeting({
        title:'',
        description:'',
        starts_at:today(),
        participants:''
      });

      await loadPage('meetings');
      await refreshDashboardStats();

      notify('Meeting saved');
    }catch(e){
      notify(e.message);
    }
  }

  async function saveDraft(e){
    e.preventDefault();

    try{
      await api('/api/emails/drafts',{
        method:'POST',
        body:JSON.stringify(draft)
      });

      setDraft({
        recipient:'',
        subject:'',
        body:''
      });

      await loadPage('emails');
      notify('Draft saved');
    }catch(e){
      notify(e.message);
    }
  }

  async function connectGmail(){
    try{
      setBusy(true);
      const result=await api('/auth/google/connect');
      window.location.href=result.authorization_url;
    }catch(e){
      notify(e.message);
      setBusy(false);
    }
  }

  async function disconnectGmail(){
    const confirmed=window.confirm(
      'Are you sure you want to disconnect your Google account?'
    );

    if(!confirmed) return;

    try{
      setDisconnectLoading(true);

      const result=await api('/auth/google/disconnect',{
        method:'DELETE'
      });

      setReplyDrafts({});
      notify(result.message||'Gmail disconnected successfully');
      await loadPage('emails');
    }catch(e){
      notify(e.message);
    }finally{
      setDisconnectLoading(false);
    }
  }

  async function generateEmailReply(emailId){
    try{
      setReplyLoadingId(emailId);

      const result=await api('/auth/google/reply-draft',{
        method:'POST',
        body:JSON.stringify({email_id:emailId})
      });

      setReplyDrafts(prev=>({
        ...prev,
        [emailId]:result.reply
      }));

      notify('AI reply generated successfully');
    }catch(e){
      notify(e.message);
    }finally{
      setReplyLoadingId(null);
    }
  }

  async function sendEmailReply(emailId){
    const reply=replyDrafts[emailId];

    if(!reply||!reply.trim()){
      notify('Please write an email reply first.');
      return;
    }

    const confirmed=window.confirm(
      'Are you sure you want to send this email reply through Gmail?'
    );

    if(!confirmed) return;

    try{
      setSendLoadingId(emailId);

      const result=await api('/auth/google/send-reply',{
        method:'POST',
        body:JSON.stringify({
          email_id:emailId,
          reply_body:reply
        })
      });

      if(result.success){
        setReplyDrafts(prev=>{
          const updated={...prev};
          delete updated[emailId];
          return updated;
        });

        notify('Email sent successfully!');
        await loadPage('emails');
      }else{
        notify('Email could not be sent.');
      }
    }catch(e){
      notify(e.message);
    }finally{
      setSendLoadingId(null);
    }
  }

  async function askAI(e){
    e.preventDefault();
    setBusy(true);
    setAnswer('');

    try{
      const r=await api('/api/ai/ask',{
        method:'POST',
        body:JSON.stringify({
          task_type:aiType,
          prompt:aiPrompt
        })
      });

      setAnswer(r.answer);
      await loadSubscription();
    }catch(e){
      setAnswer(e.message);
      await loadSubscription();
    }finally{
      setBusy(false);
    }
  }

  async function requestUpgrade(planName){
    if(planName==='free'){
      notify('Free plan is your current starter plan.');
      return;
    }

    const price=plans[planName]?.[`${billingCycle}_price`];

    const confirmed=window.confirm(
      `Submit a request for the ${planName.toUpperCase()} plan?\n\n`+
      `Billing: ${billingCycle}\n`+
      `Price: Rs. ${formatPrice(price)}\n\n`+
      'This submits an upgrade request. It does not process payment or activate the plan.'
    );

    if(!confirmed) return;

    try{
      setUpgradeLoading(planName);

      const result=await api('/api/subscription/upgrade-request',{
        method:'POST',
        body:JSON.stringify({
          plan:planName,
          billing_cycle:billingCycle
        })
      });

      notify(result.message||'Upgrade request submitted');
      await loadSubscription();
    }catch(e){
      notify(e.message);
    }finally{
      setUpgradeLoading('');
    }
  }

  async function saveProfile(){
    notify(
      'Profile editing will be available in the next backend update. Your account name is '+user.username
    );
  }

  if(!user){
    return (
      <div className="auth">
        <form className="auth-card" onSubmit={authenticate}>
          <div className="logo">AI</div>
          <h1>{authMode==='signup'?'Create your account':'Welcome back'}</h1>
          <p className="muted">Your intelligent office workspace</p>

          {authMode==='signup'&&
            <label>
              Username
              <input
                required
                minLength="3"
                value={form.username}
                onChange={e=>setForm({...form,username:e.target.value})}
                placeholder="Your name"
              />
            </label>
          }

          <label>
            Gmail / Email
            <input
              required
              type="email"
              value={form.email}
              onChange={e=>setForm({...form,email:e.target.value})}
              placeholder="you@example.com"
            />
          </label>

          <label>
            Password
            <input
              required
              minLength="8"
              type="password"
              value={form.password}
              onChange={e=>setForm({...form,password:e.target.value})}
              placeholder="At least 8 characters"
            />
          </label>

          {error&&<p className="error">{error}</p>}

          <button className="primary wide" disabled={busy}>
            {busy
              ?'Please wait…'
              :authMode==='signup'
                ?'Create account'
                :'Login'}
          </button>

          <p className="switch">
            {authMode==='signup'
              ?'Already have an account?'
              :'New to AI Office Worker?'}
            {' '}
            <button
              type="button"
              onClick={()=>{
                setAuthMode(authMode==='signup'?'login':'signup');
                setError('');
              }}
            >
              {authMode==='signup'?'Login':'Create account'}
            </button>
          </p>
        </form>
      </div>
    );
  }

  const title=nav.find(n=>n[0]===page)?.[1]||'Dashboard';

  const currentPlan=subscription?.plan||'free';
  const currentPlanName=subscription?.plan_name||'Free';

  return (
    <div className={`shell ${sidebarCollapsed?'sidebar-hidden':''}`}>

      <aside className={`sidebar ${sidebar?'open':''}`}>
        <div className="brand">
          <div className="logo small">AI</div>

          <div className="brand-title">
            <b>AI Office Worker</b>
            <small>Smart workspace</small>
          </div>

          <button
            type="button"
            className="sidebar-close"
            title="Close sidebar"
            aria-label="Close sidebar"
            onClick={()=>{
              setSidebar(false);
              setSidebarCollapsed(true);
            }}
          >
            <X size={19}/>
          </button>
        </div>

        <div className="workspace">
          <span className="online"/>My Office
          <span className="right">Workspace</span>
        </div>

        <nav>
          {nav.map(([id,label,Icon])=>(
            <button
              key={id}
              className={page===id?'selected':''}
              onClick={()=>loadPage(id)}
            >
              <Icon size={18}/>
              {label}
              {id==='subscription'&&currentPlan!=='free'&&
                <span className="nav-plan">{currentPlanName}</span>
              }
            </button>
          ))}
        </nav>

        <div className="user">
          <div className="avatar">
            {user.username[0]?.toUpperCase()}
          </div>

          <div className="usertext">
            <b>{user.username}</b>
            <small>{user.email}</small>
          </div>

          <button
            title="Logout"
            className="iconbtn"
            onClick={logout}
          >
            <LogOut size={17}/>
          </button>
        </div>
      </aside>

      {sidebar&&
        <div className="scrim" onClick={()=>setSidebar(false)}/>
      }

      <main className="main">

        <header className="topbar">
          <button
            className="menu"
            onClick={()=>{
              if(sidebarCollapsed){
                setSidebarCollapsed(false);
              }else{
                setSidebar(true);
              }
            }}
          >
            <Menu/>
          </button>

          <div>
            <div className="eyebrow">
              WORKSPACE / {title.toUpperCase()}
            </div>

            <h1>
              {page==='dashboard'
                ?`${new Date().getHours()<12?'Good morning':new Date().getHours()<17?'Good afternoon':'Good evening'}, ${user.username}`
                :title}
              {' '}<span className="blue">✦</span>
            </h1>

            <p className="muted">
              {page==='dashboard'
                ?'Manage your work, emails and meetings from one place.'
                :page==='subscription'
                  ?'Manage your plan, usage and workspace limits.'
                  :'Your office workspace, organized in one place.'}
            </p>
          </div>

          <div className="top-avatar">
            {user.username[0]?.toUpperCase()}
          </div>
        </header>

        {page==='dashboard'&&<>
          <section className="stats">
            <Stat
              label="Total tasks"
              value={data.total_tasks??'—'}
              icon={<CheckSquare/>}
            />
            <Stat
              label="Completed"
              value={data.completed_tasks??'—'}
              icon={<Check/>}
            />
            <Stat
              label="Pending tasks"
              value={data.pending_tasks??'—'}
              icon={<Clock/>}
            />
            <Stat
              label="Upcoming meetings"
              value={data.upcoming_meetings??'—'}
              icon={<CalendarDays/>}
            />
          </section>

          <section className="panel subscription-overview">
            <div className="panel-head">
              <div>
                <h3>
                  <Crown size={18} className="inline-icon"/>
                  Your subscription
                </h3>
                <p className="muted">
                  Current workspace plan and usage
                </p>
              </div>

              <button
                className="textbtn"
                onClick={()=>loadPage('subscription')}
              >
                Manage plan →
              </button>
            </div>

            <div className="subscription-summary">
              <div>
                <span className="muted">Current plan</span>
                <h2>{currentPlanName}</h2>
                <span className="tag green">
                  {subscription?.status||'active'}
                </span>
              </div>

              <div className="usage-item">
                <div className="usage-label">
                  <span>AI requests</span>
                  <b>
                    {subscription?.ai_requests_used??0} / {subscription?.ai_limit??10}
                  </b>
                </div>
                <UsageBar
                  used={subscription?.ai_requests_used||0}
                  limit={subscription?.ai_limit||10}
                />
                <small className="muted">
                  {subscription?.ai_remaining??10} requests remaining this month
                </small>
              </div>
            </div>
          </section>

          <div className="columns">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h3>Recent tasks</h3>
                  <p className="muted">Your latest work items</p>
                </div>

                <button
                  className="textbtn"
                  onClick={()=>loadPage('tasks')}
                >
                  View all →
                </button>
              </div>

              {(data.recent_tasks||[]).length
                ?data.recent_tasks.map(t=>
                  <TaskRow
                    key={t.id}
                    task={t}
                    onToggle={toggleTask}
                    onDelete={deleteTask}
                  />
                )
                :<Empty text="No tasks yet. Create your first task."/>
              }
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h3>Upcoming meetings</h3>
                  <p className="muted">Your scheduled appointments</p>
                </div>

                <button
                  className="textbtn"
                  onClick={()=>loadPage('meetings')}
                >
                  View all →
                </button>
              </div>

              {(data.upcoming||[]).length
                ?data.upcoming.map(m=>(
                  <div className="meeting-row" key={m.id}>
                    <div className="mini-icon">
                      <CalendarDays/>
                    </div>
                    <div>
                      <b>{m.title}</b>
                      <small>{new Date(m.starts_at).toLocaleString()}</small>
                    </div>
                  </div>
                ))
                :<Empty text="No upcoming meetings."/>
              }
            </section>
          </div>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>Recent Emails</h3>
                <p className="muted">Your latest messages from Gmail</p>
              </div>

              <button
                className="textbtn"
                onClick={()=>loadPage('emails')}
              >
                View all →
              </button>
            </div>

            {!data.gmailStatus?.connected
              ?<Empty text="Connect Gmail to view your recent emails."/>
              :(data.recentEmails||[]).length
                ?data.recentEmails.map(email=>(
                  <div className="email-card" key={email.id}>
                    <div className="email-heading">
                      <div className="mini-icon"><Mail/></div>

                      <div className="grow">
                        <b>{email.subject||'(No subject)'}</b>
                        <small>From: {email.sender||'Unknown sender'}</small>
                        <small>{email.date||''}</small>
                      </div>
                    </div>

                    <p className="email-snippet">
                      {email.snippet||email.body||'No message preview available.'}
                    </p>
                  </div>
                ))
                :<Empty text="No recent emails found."/>
            }
          </section>

          <section className="panel">
            <h3>Quick actions</h3>

            <div className="quick">
              <button onClick={()=>loadPage('assistant')}>
                <Sparkles/>Ask AI Assistant
              </button>
              <button onClick={()=>loadPage('emails')}>
                <Mail/>Draft an email
              </button>
              <button onClick={()=>loadPage('meetings')}>
                <CalendarDays/>Schedule meetings
              </button>
              <button onClick={()=>loadPage('tasks')}>
                <CheckSquare/>Manage tasks
              </button>
            </div>
          </section>
        </>}

        {page==='subscription'&&
          <SubscriptionPage
            subscription={subscription}
            plans={plans}
            billingCycle={billingCycle}
            setBillingCycle={setBillingCycle}
            onUpgrade={requestUpgrade}
            upgradeLoading={upgradeLoading}
            onRefresh={loadSubscription}
          />
        }

        {page==='tasks'&&<>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>Create a task</h3>
                <p className="muted">
                  {subscription?.task_limit===null
                    ?'Unlimited tasks on your current plan.'
                    :`${subscription?.tasks_used??0} of ${subscription?.task_limit??20} tasks used on your plan.`}
                </p>
              </div>

              {subscription?.task_limit!==null&&
                <span className="tag">
                  {subscription?.tasks_used??0}/{subscription?.task_limit??20}
                </span>
              }
            </div>

            <form className="form-grid" onSubmit={createTask}>
              <input
                required
                placeholder="Task title"
                value={task.title}
                onChange={e=>setTask({...task,title:e.target.value})}
              />

              <select
                value={task.priority}
                onChange={e=>setTask({...task,priority:e.target.value})}
              >
                <option>High</option>
                <option>Medium</option>
                <option>Low</option>
              </select>

              <input
                type="date"
                value={task.due_date}
                onChange={e=>setTask({...task,due_date:e.target.value})}
              />

              <input
                placeholder="Description (optional)"
                value={task.description}
                onChange={e=>setTask({...task,description:e.target.value})}
              />

              <button className="primary">
                <Plus size={16}/> Add task
              </button>
            </form>
          </section>

          <section className="panel">
            <h3>All tasks</h3>

            {(data.tasks||[]).length
              ?data.tasks.map(t=>
                <TaskRow
                  key={t.id}
                  task={t}
                  onToggle={toggleTask}
                  onDelete={deleteTask}
                />
              )
              :<Empty text="No tasks found."/>
            }
          </section>
        </>}

        {page==='assistant'&&<>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3>What can I help you with?</h3>
                <p className="muted">
                  Generate professional office content with AI.
                </p>
              </div>

              <span className="tag">AI ASSISTANT</span>
            </div>

            <div className="usage-mini">
              <Zap size={16}/>
              <span>
                Monthly usage: <b>{subscription?.ai_requests_used??0}</b> / {subscription?.ai_limit??10}
              </span>
              <button
                className="textbtn"
                onClick={()=>loadPage('subscription')}
              >
                Upgrade
              </button>
            </div>

            <label className="field-label">
              Task type
              <select
                value={aiType}
                onChange={e=>setAiType(e.target.value)}
              >
                <option>General office assistance</option>
                <option>Write a professional email</option>
                <option>Create a meeting agenda</option>
                <option>Make a task plan</option>
                <option>Summarize text</option>
              </select>
            </label>

            <label className="field-label">
              Your instruction
              <textarea
                rows="5"
                value={aiPrompt}
                onChange={e=>setAiPrompt(e.target.value)}
                placeholder="Example: Write an email to my manager requesting a meeting tomorrow."
              />
            </label>

            <button
              className="primary"
              disabled={busy||!aiPrompt.trim()}
              onClick={askAI}
            >
              <Sparkles size={16}/>
              {busy?'Generating…':'Generate response'}
            </button>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h3>Assistant response</h3>

              <button
                className="secondary"
                disabled={!answer}
                onClick={()=>{
                  navigator.clipboard?.writeText(answer);
                  notify('Copied to clipboard');
                }}
              >
                <Copy size={15}/> Copy
              </button>
            </div>

            <div className="response">
              {answer||'Your AI response will appear here.'}
            </div>
          </section>
        </>}

        {page==='emails'&&<>
          <section className="panel">
            {data.gmailStatus?.connected ? (
              <>
                <div className="panel-head">
                  <div>
                    <h3>Gmail Connected</h3>
                    <p className="muted">
                      <span className="online"/> Connected account: {data.gmailStatus.email}
                    </p>
                  </div>

                  <div className="quick">
                    <button
                      className="secondary"
                      onClick={()=>loadPage('emails')}
                    >
                      <RefreshCw size={15}/> Refresh Inbox
                    </button>

                    <button
                      className="secondary"
                      disabled={disconnectLoading}
                      onClick={disconnectGmail}
                    >
                      <LogOut size={15}/>
                      {disconnectLoading?'Disconnecting…':'Disconnect Gmail'}
                    </button>
                  </div>
                </div>

                <p className="muted">
                  AI Office Worker can now access your Gmail messages.
                </p>
              </>
            ) : (
              <>
                <h3>Connect your Gmail</h3>
                <p className="muted">
                  Connect your personal Gmail account to allow AI Office Worker to access your emails.
                </p>

                <button
                  className="primary"
                  disabled={busy}
                  onClick={connectGmail}
                >
                  <Mail size={16}/>
                  {busy?'Connecting…':'Connect Gmail'}
                </button>
              </>
            )}
          </section>

          {data.gmailStatus?.connected&&
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h3>Gmail Inbox</h3>
                  <p className="muted">Your latest emails from Gmail</p>
                </div>

                <span className="tag">
                  {data.inbox?.total??0} emails
                </span>
              </div>

              {(data.inbox?.emails||[]).length
                ?data.inbox.emails.map(email=>(
                  <div className="email-card" key={email.id}>
                    <div className="email-heading">
                      <div className="mini-icon"><Mail/></div>

                      <div className="grow">
                        <b>{email.subject||'(No subject)'}</b>
                        <small>From: {email.sender||'Unknown sender'}</small>
                        <small>{email.date||''}</small>
                      </div>
                    </div>

                    <p className="email-snippet">
                      {email.snippet||email.body||'No message preview available.'}
                    </p>

                    <button
                      className="primary"
                      disabled={
                        replyLoadingId===email.id||
                        sendLoadingId===email.id
                      }
                      onClick={()=>generateEmailReply(email.id)}
                    >
                      <Sparkles size={16}/>
                      {replyLoadingId===email.id
                        ?'Generating reply…'
                        :'Generate AI Reply'}
                    </button>

                    {replyDrafts[email.id]!==undefined&&
                      <div className="reply-box">
                        <div className="panel-head">
                          <h4>AI Reply Draft</h4>

                          <button
                            className="secondary"
                            onClick={()=>{
                              navigator.clipboard?.writeText(replyDrafts[email.id]);
                              notify('Reply copied');
                            }}
                          >
                            <Copy size={15}/> Copy reply
                          </button>
                        </div>

                        <textarea
                          rows="7"
                          className="reply-editor"
                          value={replyDrafts[email.id]}
                          onChange={e=>setReplyDrafts(prev=>({
                            ...prev,
                            [email.id]:e.target.value
                          }))}
                          placeholder="Edit your reply before sending..."
                        />

                        <p className="muted">
                          Review and edit this reply before sending it from your Gmail account.
                        </p>

                        <button
                          className="primary"
                          disabled={
                            sendLoadingId===email.id||
                            !replyDrafts[email.id]?.trim()
                          }
                          onClick={()=>sendEmailReply(email.id)}
                        >
                          <Send size={16}/>
                          {sendLoadingId===email.id
                            ?'Sending email…'
                            :'Send Email'}
                        </button>

                        <p className="muted">
                          You will be asked to confirm before the email is sent.
                        </p>
                      </div>
                    }
                  </div>
                ))
                :<Empty text="No inbox emails found. Try refreshing your inbox."/>
              }
            </section>
          }

          <section className="panel">
            <h3>Compose email draft</h3>
            <p className="muted">
              Drafts are saved in your workspace. Gmail sending requires your approval.
            </p>

            <form onSubmit={saveDraft} className="stack">
              <input
                type="email"
                placeholder="Recipient email"
                value={draft.recipient}
                onChange={e=>setDraft({...draft,recipient:e.target.value})}
              />

              <input
                placeholder="Subject"
                value={draft.subject}
                onChange={e=>setDraft({...draft,subject:e.target.value})}
              />

              <textarea
                required
                rows="5"
                placeholder="Write your message…"
                value={draft.body}
                onChange={e=>setDraft({...draft,body:e.target.value})}
              />

              <button className="primary">
                <Plus size={16}/> Save draft
              </button>
            </form>
          </section>

          <section className="panel">
            <h3>Saved drafts</h3>

            {(data.drafts||[]).length
              ?data.drafts.map(d=>(
                <div className="draft-row" key={d.id}>
                  <div>
                    <b>{d.subject||'(No subject)'}</b>
                    <small>
                      {d.recipient} · {new Date(d.created_at).toLocaleString()}
                    </small>
                    <p>{d.body}</p>
                  </div>

                  <button
                    className="iconbtn danger"
                    onClick={async()=>{
                      try{
                        await api(`/api/emails/drafts/${d.id}`,{
                          method:'DELETE'
                        });
                        loadPage('emails');
                      }catch(e){
                        notify(e.message);
                      }
                    }}
                  >
                    <Trash2/>
                  </button>
                </div>
              ))
              :<Empty text="No saved drafts yet."/>
            }
          </section>
        </>}

        {page==='meetings'&&<>
          <section className="panel">
            <h3>Schedule a meeting</h3>

            <form className="stack" onSubmit={createMeeting}>
              <input
                required
                placeholder="Meeting title"
                value={meeting.title}
                onChange={e=>setMeeting({...meeting,title:e.target.value})}
              />

              <input
                required
                type="datetime-local"
                value={meeting.starts_at}
                onChange={e=>setMeeting({...meeting,starts_at:e.target.value})}
              />

              <input
                placeholder="Participants (comma separated)"
                value={meeting.participants}
                onChange={e=>setMeeting({...meeting,participants:e.target.value})}
              />

              <textarea
                rows="3"
                placeholder="Meeting description"
                value={meeting.description}
                onChange={e=>setMeeting({...meeting,description:e.target.value})}
              />

              <button className="primary">
                <Plus size={16}/> Save meeting
              </button>
            </form>
          </section>

          <section className="panel">
            <h3>Meeting schedule</h3>

            {(data.meetings||[]).length
              ?data.meetings.map(m=>(
                <div className="meeting-row" key={m.id}>
                  <div className="mini-icon"><CalendarDays/></div>

                  <div className="grow">
                    <b>{m.title}</b>
                    <small>
                      {new Date(m.starts_at).toLocaleString()} · {m.participants||'No participants added'}
                    </small>
                  </div>

                  <button
                    className="iconbtn danger"
                    onClick={async()=>{
                      try{
                        await api(`/api/meetings/${m.id}`,{
                          method:'DELETE'
                        });
                        loadPage('meetings');
                        refreshDashboardStats();
                      }catch(e){
                        notify(e.message);
                      }
                    }}
                  >
                    <Trash2/>
                  </button>
                </div>
              ))
              :<Empty text="No meetings scheduled."/>
            }
          </section>
        </>}

        {page==='notifications'&&
          <section className="panel">
            <h3>Notifications</h3>

            {(data.notifications||[]).map(n=>(
              <div className="notice" key={n.id}>
                <Bell/>
                <div>
                  <b>{n.title}</b>
                  <p>{n.message}</p>
                </div>
              </div>
            ))}
          </section>
        }

        {page==='settings'&&
          <section className="panel">
            <h3>Profile settings</h3>

            <label className="field-label">
              Username
              <input
                value={profileName}
                onChange={e=>setProfileName(e.target.value)}
              />
            </label>

            <label className="field-label">
              Email
              <input disabled value={user.email}/>
            </label>

            <p className="muted">
              Account profile editing will be enabled after adding the profile update endpoint.
            </p>

            <button className="primary" onClick={saveProfile}>
              <UserRound size={16}/> Save changes
            </button>
          </section>
        }

        <footer>
          © {new Date().getFullYear()} AI Office Worker · Your smart workspace
        </footer>
      </main>

      <div className={`toast ${toast?'visible':''}`}>
        {toast}
      </div>
    </div>
  );
}


function SubscriptionPage({
  subscription,
  plans,
  billingCycle,
  setBillingCycle,
  onUpgrade,
  upgradeLoading,
  onRefresh
}){
  const currentPlan=subscription?.plan||'free';

  const planDetails=[
    {
      id:'free',
      title:'Free',
      description:'For individuals getting started.',
    icon: <Sparkles />,
      features:[
        '10 AI requests per month',
        'Up to 20 tasks',
        'Task management',
        'Meeting management',
        'Email drafts'
      ]
    },
    {
      id:'pro',
      title:'Pro',
      description:'For professionals who want more productivity.',
      icon:<Zap/>,
      popular:true,
      features:[
        '500 AI requests per month',
        'Unlimited tasks',
        'Everything in Free',
        'Advanced productivity usage',
        'Priority plan access'
      ]
    },
    {
      id:'business',
      title:'Business',
      description:'For teams and growing businesses.',
      icon:<Crown/>,
      features:[
        '2,000 AI requests per month',
        'Unlimited tasks',
        'Everything in Pro',
        'Higher AI usage allowance',
        'Business plan access'
      ]
    }
  ];

  const pending=subscription?.pending_upgrade;

  return (
    <div className="subscription-page">

      <section className="panel current-plan-panel">
        <div className="panel-head">
          <div>
            <span className="eyebrow">YOUR WORKSPACE PLAN</span>
            <h2>{subscription?.plan_name||'Free'} Plan</h2>
            <p className="muted">
              Your current subscription and monthly usage.
            </p>
          </div>

          <div className="current-plan-icon">
            <Crown size={27}/>
          </div>
        </div>

        <div className="current-plan-details">
          <div>
            <span className="muted">Plan status</span>
            <b className="status-active">
              <CheckCircle2 size={15}/>
              {subscription?.status||'active'}
            </b>
          </div>

          <div>
            <span className="muted">Billing cycle</span>
            <b>
              {(subscription?.billing_cycle||'monthly').toUpperCase()}
            </b>
          </div>

          <div>
            <span className="muted">Tasks used</span>
            <b>
              {subscription?.tasks_used??0}
              {subscription?.task_limit===null
                ?' / Unlimited'
                :` / ${subscription?.task_limit??20}`}
            </b>
          </div>
        </div>

        <div className="usage-item subscription-usage">
          <div className="usage-label">
            <span>Monthly AI requests</span>
            <b>
              {subscription?.ai_requests_used??0} / {subscription?.ai_limit??10}
            </b>
          </div>

          <UsageBar
            used={subscription?.ai_requests_used||0}
            limit={subscription?.ai_limit||10}
          />

          <small className="muted">
            {subscription?.ai_remaining??10} AI requests remaining this month
          </small>
        </div>

        <button
          className="secondary refresh-subscription"
          onClick={onRefresh}
        >
          <RefreshCw size={15}/> Refresh subscription
        </button>
      </section>

      {pending&&
        <section className="panel pending-upgrade">
          <div className="pending-icon">
            <Clock/>
          </div>

          <div>
            <h3>Upgrade request pending</h3>
            <p className="muted">
              Your request for {pending.plan?.toUpperCase()} ({pending.billing_cycle}) has been submitted.
            </p>
            <small>
              Request #{pending.id} · Rs. {formatPrice(pending.price_pkr)} · {pending.status}
            </small>
          </div>
        </section>
      }

      <section className="pricing-heading">
        <span className="eyebrow">SIMPLE, TRANSPARENT PRICING</span>
        <h2>Choose the right plan for your work</h2>
        <p className="muted">
          Start free and upgrade as your workspace grows.
        </p>

        <div className="billing-toggle">
          <button
            className={billingCycle==='monthly'?'active':''}
            onClick={()=>setBillingCycle('monthly')}
          >
            Monthly
          </button>

          <button
            className={billingCycle==='yearly'?'active':''}
            onClick={()=>setBillingCycle('yearly')}
          >
            Yearly
            <span>Save more</span>
          </button>
        </div>
      </section>

      <div className="pricing-grid">
        {planDetails.map(item=>{
          const config=plans[item.id]||{};
          const price=config[`${billingCycle}_price`]??0;
          const isCurrent=currentPlan===item.id;
          const isPending=pending?.plan===item.id;

          return (
            <section
              className={`pricing-card ${item.popular?'popular':''} ${isCurrent?'current':''}`}
              key={item.id}
            >
              {item.popular&&
                <div className="popular-label">MOST POPULAR</div>
              }

              <div className="pricing-card-top">
                <div className="pricing-icon">
                  {item.icon}
                </div>

                <h3>{item.title}</h3>
                <p className="muted">{item.description}</p>
              </div>

              <div className="price">
                <strong>
                  Rs. {formatPrice(price)}
                </strong>
                <span>/{billingCycle==='monthly'?'month':'year'}</span>
              </div>

              <div className="pricing-divider"/>

              <div className="feature-list">
                {item.features.map((feature,index)=>(
                  <div className="feature-item" key={index}>
                    <CheckCircle2 size={17}/>
                    <span>{feature}</span>
                  </div>
                ))}
              </div>

              <div className="pricing-action">
                {isCurrent?(
                  <button className="secondary wide" disabled>
                    <Check size={16}/> Current plan
                  </button>
                ):isPending?(
                  <button className="secondary wide" disabled>
                    <Clock size={16}/> Request pending
                  </button>
                ):(
                  <button
                    className={item.popular?'primary wide':'secondary wide'}
                    disabled={!!upgradeLoading}
                    onClick={()=>onUpgrade(item.id)}
                  >
                    {upgradeLoading===item.id
                      ?'Submitting…'
                      :`Choose ${item.title}`}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <section className="panel billing-note">
        <ShieldCheck size={22}/>
        <div>
          <h3>Secure subscription management</h3>
          <p className="muted">
            Upgrade requests are recorded for review. A paid plan is not activated until payment is verified. Online payment processing has not yet been connected.
          </p>
        </div>
      </section>
    </div>
  );
}


function UsageBar({used,limit}){
  const percentage=limit>0
    ?Math.min(100,(used/limit)*100)
    :0;

  return (
    <div className="usage-track">
      <div
        className="usage-fill"
        style={{width:`${percentage}%`}}
      />
    </div>
  );
}


function Stat({label,value,icon}){
  return (
    <div className="stat">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        <small>Workspace overview</small>
      </div>

      <div className="stat-icon">{icon}</div>
    </div>
  );
}


function TaskRow({task,onToggle,onDelete}){
  return (
    <div className="task-row">
      <button
        className={`tick ${task.completed?'checked':''}`}
        onClick={()=>onToggle(task)}
      >
        {task.completed&&<Check size={14}/>}
      </button>

      <div className="grow">
        <b className={task.completed?'strike':''}>
          {task.title}
        </b>
        <small>
          {task.description||task.due_date||'No description'} · {task.priority} priority
        </small>
      </div>

      <span className={`tag ${task.completed?'green':''}`}>
        {task.completed?'Completed':'Pending'}
      </span>

      <button
        className="iconbtn danger"
        onClick={()=>onDelete(task.id)}
        title="Delete task"
      >
        <Trash2 size={16}/>
      </button>
    </div>
  );
}


function Empty({text}){
  return <div className="empty">{text}</div>;
}

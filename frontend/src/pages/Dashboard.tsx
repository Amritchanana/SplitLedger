import Dialog from '../components/Dialog';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { QrCode, ArrowRight, ShieldCheck } from 'lucide-react';
import { getGroups, createGroup, addGroupMember, joinGroup } from '../api/groupsApi';
import { getWhatsAppStatus } from '../api/whatsappApi';
import { useAuth } from '../context/AuthContext';
import Button from '../components/Button';
import Card from '../components/Card';
import WhatsAppConnectDialog from '../components/WhatsAppConnectDialog';

export default function Dashboard() {
  const { user, logout } = useAuth();
  const qc = useQueryClient();
  const [showModal, setShowModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [participants, setParticipants] = useState([{ name: '', phoneNumber: '' }]);
  const [showMemberModal, setShowMemberModal] = useState(false);
  const [memberGroupId, setMemberGroupId] = useState('');
  const [memberName, setMemberName] = useState('');
  const [memberPhone, setMemberPhone] = useState('');
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showWhatsAppDialog, setShowWhatsAppDialog] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [copiedCode, setCopiedCode] = useState('');
  const [formError, setFormError] = useState('');

  const { data: groups = [], isLoading, error } = useQuery({
    queryKey: ['groups'],
    queryFn: getGroups
  });

  const { data: waStatus } = useQuery({
    queryKey: ['whatsapp-status'],
    queryFn: getWhatsAppStatus,
    enabled: !!user?.isOperator,
    staleTime: 10_000
  });

  const createMutation = useMutation({
    mutationFn: () => {
      return createGroup(groupName, participants.filter(participant => participant.name.trim() && participant.phoneNumber.trim()));
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setShowModal(false);
      setGroupName('');
      setParticipants([{ name: '', phoneNumber: '' }]);
      setFormError('');
    },
    onError: (err: any) => setFormError(err.message)
  });

  const memberMutation = useMutation({
    mutationFn: () => addGroupMember(memberGroupId, memberPhone.replace(/\D/g, ''), memberName),
    onSuccess: () => { qc.invalidateQueries(); setShowMemberModal(false); setMemberName(''); setMemberPhone(''); setFormError(''); },
    onError: (err: any) => setFormError(err.message)
  });

  const joinMutation = useMutation({
    mutationFn: () => joinGroup(inviteCode.trim()),
    onSuccess: () => {
      qc.invalidateQueries();
      setShowJoinModal(false);
      setInviteCode('');
      setFormError('');
    },
    onError: (err: any) => setFormError(err.message)
  });

  const copyInviteCode = async (code: string) => {
    try { await navigator.clipboard.writeText(code); setCopiedCode(code); }
    catch { setFormError('Clipboard unavailable. Select and copy the displayed invite code.'); }
    setTimeout(() => setCopiedCode(''), 1500);
  };

  return (
    <div className="max-w-4xl mx-auto mt-6 px-4">
      {/* Header */}
      <div className="flex justify-between items-center mb-6">
        <div>
          <h2 className="text-3xl font-bold text-gray-800">Your Groups</h2>
          <p className="text-gray-500 text-sm">Signed in as {user?.name}</p>
        </div>
        <div className="flex gap-3">
          <Button
            onClick={() => setShowModal(true)}
          >
            + New Group
          </Button>
          <Button
            variant="secondary"
            onClick={() => { setShowJoinModal(true); setFormError(''); }}
          >
            Join Group
          </Button>
          <Button
            variant="ghost"
            onClick={logout}
          >
            Logout
          </Button>
        </div>
      </div>

      {/* WhatsApp Connection Banner */}
      {user?.isOperator && <div className="mb-6">
        {waStatus?.status === 'READY' ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white shrink-0">
                <ShieldCheck size={20} />
              </span>
              <div>
                <p className="text-sm font-bold text-emerald-900">
                  WhatsApp Bot Active {waStatus.botInfo?.phone ? `(+${waStatus.botInfo.phone})` : ''}
                </p>
                <p className="text-xs text-emerald-700">Listening for @bot split commands in your WhatsApp groups.</p>
              </div>
            </div>
            <Link to="/whatsapp" className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 hover:text-emerald-950">
              Manage WhatsApp <ArrowRight size={14} />
            </Link>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="grid h-9 w-9 place-items-center rounded-xl bg-amber-500 text-white shrink-0">
                <QrCode size={20} />
              </span>
              <div>
                <p className="text-sm font-bold text-amber-950">WhatsApp Bot Not Connected</p>
                <p className="text-xs text-amber-800">Scan QR code in dashboard to link your WhatsApp and track group splits automatically.</p>
              </div>
            </div>
            <button type="button" onClick={() => setShowWhatsAppDialog(true)} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 transition">
              Connect via QR Code <ArrowRight size={14} />
            </button>
          </div>
        )}
      </div>

      }
      {/* Loading / Error */}
      {isLoading && <p className="text-gray-500">Loading groups...</p>}
      {Boolean(error) && <p className="text-red-500">Failed to load groups: {error instanceof Error ? error.message : 'Unknown error'}</p>}

      {/* Groups grid */}
      {!isLoading && groups.length === 0 && (
        <div className="text-center py-16 text-gray-400">
          <p className="text-5xl mb-4">Groups</p>
          <p className="text-lg">No groups yet. Create one to get started!</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {groups.map(group => (
          <Card
            key={group.id}
            className="p-6 transition hover:-translate-y-0.5"
          >
            <Link to={`/group/${group.id}`} className="block"><h3 className="text-xl font-semibold text-gray-800">{group.name}</h3><p className="text-gray-500 mt-1 text-sm">{group.members?.length || 0} member{group.members?.length !== 1 ? 's' : ''}</p><p className="text-blue-600 mt-3 text-sm font-medium">View expenses & balances →</p></Link>
            {group.invite_code && <button
              onClick={() => void copyInviteCode(group.invite_code!)}
              className="mt-3 text-left text-xs text-gray-400 hover:text-blue-600"
            >
              {copiedCode === group.invite_code ? 'Invite code copied' : `Invite code: ${group.invite_code}`}
            </button>}
            {group.created_by === user?.id && !group.whatsapp_group_id?.endsWith('@g.us') && <button onClick={() => { setMemberGroupId(group.id); setShowMemberModal(true); setFormError(''); }} className="mt-2 block text-xs font-semibold text-wine-600">Add participant</button>}
          </Card>
        ))}
      </div>

      {/* Create Group Modal */}
      {showModal && (
        <Dialog onClose={() => setShowModal(false)} label="Create group">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md mx-4">
            <h3 className="text-xl font-bold mb-4">Create New Group</h3>
            {formError && (
              <p className="mb-3 text-red-600 text-sm bg-red-50 p-2 rounded">{formError}</p>
            )}
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Group Name</label>
                <input
                  className="w-full border border-gray-300 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  placeholder="e.g. Goa Trip"
                  value={groupName}
                  onChange={e => setGroupName(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Member Phone Numbers <span className="text-gray-400">(comma-separated, optional)</span>
                </label>
                {participants.map((participant, index) => <div key={index} className="mb-2 flex gap-2"><input className="min-w-0 flex-1 border border-gray-300 rounded-lg p-3" placeholder="Name" value={participant.name} onChange={event => setParticipants(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} /><input className="min-w-0 flex-1 border border-gray-300 rounded-lg p-3" placeholder="Phone number" value={participant.phoneNumber} onChange={event => setParticipants(current => current.map((item, itemIndex) => itemIndex === index ? { ...item, phoneNumber: event.target.value } : item))} /></div>)}
                <Button type="button" variant="ghost" size="sm" onClick={() => setParticipants(current => [...current, { name: '', phoneNumber: '' }])}>Add another participant</Button>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button
                onClick={() => createMutation.mutate()}
                disabled={!groupName || createMutation.isPending}
                className="flex-1"
              >
                {createMutation.isPending ? 'Creating...' : 'Create Group'}
              </button>
              <button
                onClick={() => { setShowModal(false); setFormError(''); }}
                className="flex-1 border border-gray-300 text-gray-600 p-3 rounded-lg hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </Dialog>
      )}

      {showJoinModal && (
        <Dialog onClose={() => setShowJoinModal(false)} label="Join group">
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md mx-4">
            <h3 className="text-xl font-bold mb-4">Join a Group</h3>
            {formError && <p className="mb-3 text-red-600 text-sm bg-red-50 p-2 rounded">{formError}</p>}
            <label className="block text-sm font-medium text-gray-700 mb-1">Invite code</label>
            <input
              autoFocus
              className="w-full border border-gray-300 rounded-lg p-3 focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Paste a group invite code"
              value={inviteCode}
              onChange={event => setInviteCode(event.target.value)}
            />
            <div className="flex gap-3 mt-6">
              <button onClick={() => joinMutation.mutate()} disabled={!inviteCode.trim() || joinMutation.isPending} className="flex-1 bg-blue-600 text-white p-3 rounded-lg font-semibold hover:bg-blue-700 disabled:opacity-50">{joinMutation.isPending ? 'Joining...' : 'Join Group'}</button>
              <button onClick={() => { setShowJoinModal(false); setFormError(''); }} className="flex-1 border border-gray-300 text-gray-600 p-3 rounded-lg hover:bg-gray-50">Cancel</button>
            </div>
          </div>
        </Dialog>
      )}

      {showMemberModal && <Dialog onClose={() => setShowMemberModal(false)} label="Add participant"><div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md mx-4"><h3 className="text-xl font-bold mb-4">Add participant</h3>{formError && <p className="mb-3 text-red-600 text-sm bg-red-50 p-2 rounded">{formError}</p>}<input className="mb-3 w-full border border-gray-300 rounded-lg p-3" placeholder="Participant name" value={memberName} onChange={event => setMemberName(event.target.value)} /><input className="w-full border border-gray-300 rounded-lg p-3" placeholder="Phone number" value={memberPhone} onChange={event => setMemberPhone(event.target.value)} /><div className="flex gap-3 mt-6"><Button className="flex-1" onClick={() => memberMutation.mutate()} disabled={!memberName || !memberPhone || memberMutation.isPending}>{memberMutation.isPending ? 'Adding...' : 'Add participant'}</Button><Button variant="secondary" className="flex-1" onClick={() => setShowMemberModal(false)}>Cancel</Button></div></div></Dialog>}
      {showWhatsAppDialog && <WhatsAppConnectDialog onClose={() => setShowWhatsAppDialog(false)} />}
    </div>
  );
}

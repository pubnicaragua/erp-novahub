let googlePlaces = readStore(GOOGLE_CATALOG_KEY, []);
const deletedBusinessKeys = new Set(readStore(DELETED_BUSINESSES_KEY, []));
let remoteProspects = [];
let businesses = HAS_AUTHENTICATED_TENANT ? [] : [...seed];
let filtered = [];
let listLimit = 140;
let selectedZone = 'Todos';
let labelMode = mapLayers.labelMode;
let pipelineFilter = 'all';
const initialView = ['map','kanban','history'].includes(mapQuery.get('view') || '') ? mapQuery.get('view') : 'map';
let activeView = initialView;
const kanbanStageExpanded = new Map();
let googleSearchRun = 0;
let markerById = new Map();
let userLocationMarker = null;
let userLocationCircle = null;
let lastKnownCoords = null;
let recentGpsCapturesByUser = null;
let recentGpsCapturesRequestedAt = 0;
let recentGpsCapturesInFlight = null;
let gpsIndicatorTimer = null;
let pendingEvidenceBusinessId = null;
let pendingQuickPointPhoto = false;
let pendingQuickPointFile = null;
let pendingQuickPointPreviewUrl = null;
let evidencePickerReturnFocus = null;
let pendingPointSource = 'mapa';
let pendingPointAccuracy = null;
let pendingPointMarker = null;
let quickPointLocationRequestId = 0;
let pendingPortfolioLocationSelection = null;
let portfolioLocationRequestId = 0;
let portfolioLocationPreviewMarker = null;
let focusedQuickPointMarker = null;
let focusedQuickPointBusinessId = null;
let historyFocusedBusinessId = null;
let historyFocusMarker = null;
let presenceMarkers = new Map();
let presenceClusterMarkers = new Map();
let mixedClusterMarkers = new Map();
let presenceClusterLines = new Map();
let expandedPresenceClusterKey = null;
let presenceClusterListOpen = false;
let presenceClusterListGroupKey = null;
let mixedClusterListOpen = false;
let mixedClusterListGroupKey = null;
let pendingPresenceClosePointer = null;
const storedPresenceSharing = localStorage.getItem(PRESENCE_STORAGE_KEY);
let presenceSharingEnabled = IS_PLATFORM_ADMIN ? storedPresenceSharing === 'true' : storedPresenceSharing !== 'false';
let presenceWatchId = null;
let presenceWatchRequested = false;
let lastPresenceSentAt = 0;
let presenceSyncInFlight = false;
let presenceRequestInFlight = false;
let lastSentPresenceCoords = null;
let remoteProspectsLoading = false;
let remoteProspectsRefreshRequested=false;
let remoteRoutesLoading = false;
let remoteRoutesRefreshRequested = false;
let lastRemoteProspectsSignature = '';
let legacyCatalogSyncInFlight = false;
let lastRemoteRefreshAt = 0;
let lastOutboxFlushAt = 0;
let forceSalesRealtimeConnected = false;
let forceSalesRefreshInFlight = false;
let forceSalesRefreshScope = new Set();
let forceSalesRefreshTimer = 0;
let forceSalesRefreshImmediate = false;
let forceSalesLastRefreshAt = 0;
const FORCE_SALES_REFRESH_MIN_MS = 5000;
const forceSalesSyncErrors = new Map();
let currentPopupBusinessId = null;
let businessDetailPositionFrame = 0;
let nativeInfoWindowOpen = false;
let parentMapOverlayState = null;
let parentMapOverlayFrame = 0;
function scheduleParentMapOverlayState(){
  if(window.parent===window||parentMapOverlayFrame)return;
  parentMapOverlayFrame=window.requestAnimationFrame(()=>{
    parentMapOverlayFrame=0;
    const selectors='#routeModal,#businessDetailOverlay,.modal-backdrop,.quick-capture';
    const open=[...document.querySelectorAll(selectors)].some(panel=>{
      if(panel.hidden)return false;
      const style=window.getComputedStyle(panel);
      return style.display!=='none'&&style.visibility!=='hidden';
    });
    if(parentMapOverlayState===open)return;
    parentMapOverlayState=open;
    window.parent.postMessage({source:'novahub-force-sales',type:'force-sales-map-overlay-state',open},window.location.origin);
  });
}
if(window.parent!==window){
  const mapOverlayObserver=new MutationObserver(scheduleParentMapOverlayState);
  document.querySelectorAll('#routeModal,#businessDetailOverlay,.modal-backdrop,.quick-capture').forEach(panel=>{
    mapOverlayObserver.observe(panel,{attributes:true,attributeFilter:['hidden','class','style']});
  });
  scheduleParentMapOverlayState();
}
const gpsRuntimeToggle=document.getElementById('gpsRuntimeToggle');
function syncGpsRuntimeToggle(data={}){
  if(!gpsRuntimeToggle)return;
  const available=Boolean(data.available);
  const gps=String(data.gps||'stopped');
  const label=String(data.label||'Captura GPS detenida');
  gpsRuntimeToggle.hidden=!available;
  gpsRuntimeToggle.dataset.gpsState=gps;
  gpsRuntimeToggle.dataset.panelOpen=String(Boolean(data.panelOpen));
  gpsRuntimeToggle.setAttribute('aria-expanded',String(Boolean(data.panelOpen)));
  gpsRuntimeToggle.setAttribute('aria-label',`Estado del rastreo GPS: ${label}`);
  gpsRuntimeToggle.title=`Estado del rastreo GPS: ${label}`;
}
window.addEventListener('message',event=>{
  if(event.origin!==window.location.origin||event.source!==window.parent||event.data?.source!=='novahub-force-sales'||event.data?.type!=='force-sales-gps-state')return;
  syncGpsRuntimeToggle(event.data);
});
gpsRuntimeToggle?.addEventListener('click',()=>{
  if(window.parent===window)return;
  const rect=gpsRuntimeToggle.getBoundingClientRect();
  window.parent.postMessage({
    source:'novahub-force-sales',type:'force-sales-gps-panel-toggle',open:gpsRuntimeToggle.getAttribute('aria-expanded')!=='true',
    controlRect:{left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom},
  },window.location.origin);
});

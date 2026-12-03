import CommuteGame from "@/components/CommuteGame";

export default function Home() {
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6">
      <header>
        <h1 className="text-2xl font-bold">Walk or Bus? 빛가람동 → KENTECH 출근 게임</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          출발 지점과 시각을 고르면 실제 정류장 데이터로 도착 시각을 계산해요. 그다음 직접 걸어서 정류장까지 가 보세요. 버스를 놓치면 어떻게 될까요?
        </p>
      </header>
      <CommuteGame />
      <footer className="pt-2 text-xs text-slate-500">
        Data Literacy Foundations Final Project · 2D prototype · 데이터: 공공데이터포털
      </footer>
    </main>
  );
}

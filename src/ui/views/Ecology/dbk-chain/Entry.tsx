import React from 'react';
import { Route, Routes } from 'react-router';

import { DbkChainBridge } from './pages/Bridge';
import { DbkChainHome } from './pages/Home';
import { DbkChainMintNFT } from './pages/MintNFT';

export const DbkChainEntry = () => {
  return (
    <Routes>
      <Route index element={<DbkChainHome />} />
      <Route path="mintNft/*" element={<DbkChainMintNFT />} />
      <Route path="bridge/*" element={<DbkChainBridge />} />
    </Routes>
  );
};
